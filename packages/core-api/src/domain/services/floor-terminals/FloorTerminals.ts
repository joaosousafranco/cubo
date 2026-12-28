import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  EMPTY_HISTORY,
  TERMINAL_TITLE_MAX,
  Terminal,
  type TerminalHistory,
  type TerminalOpener,
  type TerminalTab,
} from '../../models/Terminal';
import type { TerminalFailure } from '../../models/TerminalFailure';
import { TerminalNotFoundFailure } from '../../models/TerminalNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type PseudoTerminal,
  PseudoTerminals,
  type TerminalCommand,
} from '../../ports/PseudoTerminals';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';

/** How long output gathers before it goes out: one message per batch, not one per byte. */
export const OUTPUT_BATCH_MS = 30;

/** A command an agent runs is done once its terminal has been quiet this long. */
export const QUIET_MS = 500;

/** The longest an agent waits for a command, unless it asks for longer. */
export const DEFAULT_WAIT_MS = 20_000;

/** The most an agent may wait for one command. */
export const MAX_WAIT_MS = 300_000;

/** How many of the last lines an agent reads, unless it asks for more. */
export const DEFAULT_READ_LINES = 60;

export type StartOptions = {
  readonly cols?: number;
  readonly rows?: number;
  readonly cwd?: string;
  /** A program to run in the tab instead of a shell; the tab is named after it. */
  readonly command?: TerminalCommand;
};

type Open = {
  tab: TerminalTab;
  readonly pty: PseudoTerminal;
  history: TerminalHistory;
  pending: string;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Who hears each piece of output as it arrives; an empty piece means the shell ended. */
  readonly listeners: Set<(data: string) => void>;
};

/** What an agent's command printed, as plain text, and whether the shell is still running. */
export type CommandOutput = { readonly output: string; readonly running: boolean };

/**
 * Each floor's terminal tabs: a real shell in the floor's folder, which the user and the floor's agents share. Output is
 * batched and numbered, and the newest part kept, so a pane that opens late can show what came before.
 */
@Injectable()
export class FloorTerminals {
  private readonly open = new Map<string, Open>();

  /** How long output gathers before it is sent. */
  protected readonly batchMs: number = OUTPUT_BATCH_MS;
  /** How long a terminal stays quiet before a wait for its output ends. */
  protected readonly quietMs: number = QUIET_MS;

  constructor(
    private readonly floors: FloorsRepository,
    private readonly ptys: PseudoTerminals,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly terminal: Terminal,
  ) {}

  /** The open tabs, oldest first; only a floor's when it is named. */
  list(floorId?: string): readonly TerminalTab[] {
    return [...this.open.values()]
      .map(({ tab }) => tab)
      .filter((tab) => !floorId || tab.floorId === floorId);
  }

  /** A tab with a new shell, in the floor's folder or the `cwd` given (a task's worktree). */
  async start(
    floorId: string,
    openedBy: TerminalOpener,
    { cols = 100, rows = 30, cwd, command }: StartOptions = {},
  ): Promise<Result<TerminalTab, FloorNotFoundFailure | StorageFailure | TerminalFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const [pty, spawnFailure] = this.ptys.spawn({
      cwd: cwd ?? floor.path,
      cols,
      rows,
      ...(command ? { command } : {}),
    });
    if (spawnFailure) return Fail(spawnFailure);
    const numbers = this.list(floorId).map((tab) => tab.number);
    const tab: TerminalTab = {
      id: this.ids.newId('tab'),
      floorId,
      number: Math.max(0, ...numbers) + 1,
      title: command
        ? [command.file, ...command.args].join(' ').slice(0, TERMINAL_TITLE_MAX)
        : floor.name,
      openedBy,
      status: 'running',
      createdAt: this.clock.now(),
    };
    const entry: Open = {
      tab,
      pty,
      history: EMPTY_HISTORY,
      pending: '',
      timer: undefined,
      listeners: new Set(),
    };
    this.open.set(tab.id, entry);
    pty.onData((data) => this.received(entry, data));
    pty.onExit((exitCode) => this.ended(entry, exitCode));
    this.events.publish({ type: 'office.changed' });
    return Ok(tab);
  }

  input(tabId: string, data: string): Result<void, TerminalNotFoundFailure> {
    const [entry, failure] = this.find(tabId);
    if (failure) return Fail(failure);
    if (entry.tab.status === 'running') entry.pty.write(data);
    return Ok(undefined);
  }

  resize(tabId: string, cols: number, rows: number): Result<void, TerminalNotFoundFailure> {
    const [entry, failure] = this.find(tabId);
    if (failure) return Fail(failure);
    if (entry.tab.status === 'running') entry.pty.resize(cols, rows);
    return Ok(undefined);
  }

  /** What the tab printed so far, for a pane that opens late; output after it comes numbered from `seq`. */
  history(tabId: string): Result<TerminalHistory, TerminalNotFoundFailure> {
    const [entry, failure] = this.find(tabId);
    if (failure) return Fail(failure);
    this.flush(entry);
    return Ok(entry.history);
  }

  close(tabId: string): Result<void, TerminalNotFoundFailure> {
    const [entry, failure] = this.find(tabId);
    if (failure) return Fail(failure);
    this.end(entry);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /** A floor that closes takes its terminals with it. */
  closeFloor(floorId: string): void {
    const closing = [...this.open.values()].filter(({ tab }) => tab.floorId === floorId);
    for (const entry of closing) this.end(entry);
    if (closing.length > 0) this.events.publish({ type: 'office.changed' });
  }

  shutdown(): void {
    for (const entry of [...this.open.values()]) this.end(entry);
  }

  /** The floor's tab with that number. */
  numbered(floorId: string, number: number): TerminalTab | undefined {
    return this.list(floorId).find((tab) => tab.number === number);
  }

  /** The last lines the tab printed, as plain text. */
  read(tabId: string, lines = DEFAULT_READ_LINES): Result<CommandOutput, TerminalNotFoundFailure> {
    const [history, failure] = this.history(tabId);
    if (failure) return Fail(failure);
    const output = this.terminal
      .plainText(history.text)
      .replace(/\n+$/, '')
      .split('\n')
      .slice(-lines)
      .join('\n');
    return Ok({ output, running: this.isRunning(tabId) });
  }

  /** Types keys into the tab: plain text with `{enter}`, `{ctrl-c}` and the like. */
  sendKeys(tabId: string, keys: string): Result<void, TerminalNotFoundFailure> {
    return this.input(tabId, this.terminal.keysToInput(keys));
  }

  /**
   * Types a command and gives back what it printed, once the terminal has been quiet for a moment, or when `waitMs` is up
   * (the command may still be running then).
   */
  async run(
    tabId: string,
    command: string,
    waitMs = DEFAULT_WAIT_MS,
  ): Promise<Result<CommandOutput, TerminalNotFoundFailure>> {
    const [entry, failure] = this.find(tabId);
    if (failure) return Fail(failure);
    let output = '';
    const collect = (data: string) => {
      output += data;
    };
    entry.listeners.add(collect);
    entry.pty.write(`${command}\r`);
    await this.quiet(entry, Math.min(Math.max(waitMs, this.quietMs), MAX_WAIT_MS));
    entry.listeners.delete(collect);
    return Ok({ output: this.terminal.plainText(output), running: entry.tab.status === 'running' });
  }

  /** Everything the tab printed, as plain text, and how it ended when it has. */
  output(
    tabId: string,
  ): Result<CommandOutput & { readonly exitCode?: number }, TerminalNotFoundFailure> {
    const [history, failure] = this.history(tabId);
    if (failure) return Fail(failure);
    const { status, exitCode } = this.open.get(tabId)!.tab;
    return Ok({
      output: this.terminal.plainText(history.text),
      running: status === 'running',
      ...(exitCode === undefined ? {} : { exitCode }),
    });
  }

  /** Waits until what runs in the tab ends: its exit code. */
  async exited(
    tabId: string,
  ): Promise<Result<{ readonly exitCode?: number }, TerminalNotFoundFailure>> {
    const [entry, failure] = this.find(tabId);
    if (failure) return Fail(failure);
    if (entry.tab.status === 'running') {
      await new Promise<void>((resolve) => {
        const heard = (data: string) => {
          if (data) return;
          entry.listeners.delete(heard);
          resolve();
        };
        entry.listeners.add(heard);
      });
    }
    return Ok(entry.tab.exitCode === undefined ? {} : { exitCode: entry.tab.exitCode });
  }

  /** Stops what runs in the tab; the tab stays, with what it printed. */
  kill(tabId: string): Result<void, TerminalNotFoundFailure> {
    const [entry, failure] = this.find(tabId);
    if (failure) return Fail(failure);
    if (entry.tab.status === 'running') entry.pty.kill();
    return Ok(undefined);
  }

  private isRunning(tabId: string): boolean {
    return this.open.get(tabId)?.tab.status === 'running';
  }

  /** Waits until the shell has been quiet for a moment, has ended, or `limitMs` is up. */
  private quiet(entry: Open, limitMs: number): Promise<void> {
    return new Promise((resolve) => {
      let quietTimer: ReturnType<typeof setTimeout>;
      const finish = () => {
        clearTimeout(quietTimer);
        clearTimeout(limit);
        entry.listeners.delete(heard);
        resolve();
      };
      const restart = () => {
        clearTimeout(quietTimer);
        quietTimer = setTimeout(finish, this.quietMs);
      };
      const heard = (data: string) => (data ? restart() : finish());
      const limit = setTimeout(finish, limitMs);
      entry.listeners.add(heard);
      restart();
    });
  }

  private find(tabId: string): Result<Open, TerminalNotFoundFailure> {
    const entry = this.open.get(tabId);
    return entry ? Ok(entry) : Fail(new TerminalNotFoundFailure(tabId));
  }

  private received(entry: Open, data: string): void {
    entry.pending += data;
    entry.timer ??= setTimeout(() => this.flush(entry), this.batchMs);
    for (const listener of [...entry.listeners]) listener(data);
  }

  private flush(entry: Open): void {
    clearTimeout(entry.timer);
    entry.timer = undefined;
    if (!entry.pending) return;
    const data = entry.pending;
    entry.pending = '';
    entry.history = this.terminal.appendOutput(entry.history, data);
    this.events.publish({
      type: 'terminal.output',
      tabId: entry.tab.id,
      seq: entry.history.seq,
      data,
    });
    const title = this.terminal.oscTitle(data);
    if (title && title !== entry.tab.title) {
      entry.tab = { ...entry.tab, title };
      this.events.publish({ type: 'office.changed' });
    }
  }

  private ended(entry: Open, exitCode: number): void {
    if (!this.open.has(entry.tab.id)) return;
    this.flush(entry);
    entry.tab = { ...entry.tab, status: 'exited', exitCode };
    for (const listener of [...entry.listeners]) listener('');
    this.events.publish({ type: 'office.changed' });
  }

  private end(entry: Open): void {
    clearTimeout(entry.timer);
    this.open.delete(entry.tab.id);
    if (entry.tab.status === 'running') entry.pty.kill();
    // Whoever waits on the tab hears that it ended.
    for (const listener of [...entry.listeners]) listener('');
  }
}
