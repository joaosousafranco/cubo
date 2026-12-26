import type { CommandInput, CommandName } from '@cubo/contract/contract/Commands';
import type { FolderListing } from '@cubo/contract/contract/Folders';
import type { Notice } from '@cubo/contract/contract/Notices';
import type {
  ScriptText,
  StaffingCheckView,
  TaskStartView,
  TerminalHistoryView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { OfficeFailure } from '../../models/OfficeFailure';
import { INITIAL_STATE, type OfficeState, type StartTarget } from '../../models/OfficeState';
import type { OfficeStateChanges } from '../../models/OfficeStateChanges';
import type { PairingOutcome } from '../../models/PairingOutcome';
import type {
  BrowserStreamHandle,
  BrowserStreamHandlers,
  BrowserStreams,
} from '../../ports/BrowserStreams';
import type { FramePainter } from '../../ports/FramePainter';
import type { OfficeClient } from '../../ports/OfficeClient';

export type NewTask = Omit<CommandInput<'tasks.create'>, 'startId' | 'target'> & {
  readonly target: StartTarget;
};

export type FilesClient = Pick<
  OfficeClient,
  | 'workspaces'
  | 'findFiles'
  | 'listFiles'
  | 'readFile'
  | 'fileChanges'
  | 'fileDiff'
  | 'taskFiles'
  | 'taskDiff'
  | 'rawUrl'
>;

export type UsageClient = Pick<OfficeClient, 'usage' | 'slots'>;

type Listener = () => void;

type NoticeListener = (notice: Notice) => void;

/** A piece of a terminal tab's output, numbered. */
export type TerminalOutput = { readonly seq: number; readonly data: string };

type TerminalListener = (output: TerminalOutput) => void;

type RefusalListener = (failure: OfficeFailure) => void;

/** The office as this page knows it, kept current from the server's events. */
export class OfficeStore {
  private state: OfficeState = INITIAL_STATE;
  private readonly listeners = new Set<Listener>();
  private readonly noticeListeners = new Set<NoticeListener>();
  private readonly terminalListeners = new Map<string, Set<TerminalListener>>();
  private readonly refusalListeners = new Set<RefusalListener>();

  /** A floor's files: the workspaces, their folders and files, and what changed. */
  readonly files: FilesClient;
  /** Where the tokens went, and the office's slots. */
  readonly usage: UsageClient;

  constructor(
    private readonly client: OfficeClient,
    private readonly changes: OfficeStateChanges,
    private readonly browsers: BrowserStreams,
    private readonly painter: FramePainter,
  ) {
    this.files = client;
    this.usage = client;
  }

  /** Pairs this page with the office; unless it is paired it cannot be opened. */
  pair(): Promise<PairingOutcome> {
    return this.client.pair();
  }

  readonly getState = (): OfficeState => this.state;

  readonly subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Each notice as it arrives, for its toast; the notices kept in the snapshot are not told again. */
  readonly subscribeNotices = (listener: NoticeListener): (() => void) => {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  };

  /** A terminal tab's output as it arrives; it is not kept, so a pane reads the history first. */
  readonly subscribeTerminal = (tabId: string, listener: TerminalListener): (() => void) => {
    const listeners = this.terminalListeners.get(tabId) ?? new Set();
    listeners.add(listener);
    this.terminalListeners.set(tabId, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.terminalListeners.delete(tabId);
    };
  };

  /** Opens a browser tab's live view, on a connection of its own; the pane closes it when it stops showing the tab. */
  openBrowser(tabId: string, handlers: BrowserStreamHandlers): BrowserStreamHandle {
    return this.browsers.open(tabId, handlers);
  }

  /** Draws a picture of a browser tab on the canvas of the pane showing it. */
  paintBrowser(canvas: HTMLCanvasElement, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    return this.painter.paint(canvas, bytes);
  }

  terminalHistory(tabId: string): Promise<Result<TerminalHistoryView, OfficeFailure>> {
    return this.client.terminalHistory(tabId);
  }

  scriptText(scriptId: string): Promise<Result<ScriptText, OfficeFailure>> {
    return this.client.scriptText(scriptId);
  }

  connect(): () => void {
    return this.client.events({
      onEvent: (event) => {
        this.update(this.changes.applyServerEvent(this.state, event));
        if (event.type === 'notice')
          for (const listener of this.noticeListeners) listener(event.notice);
        if (event.type === 'terminal')
          for (const listener of this.terminalListeners.get(event.tabId) ?? []) listener(event);
      },
      onStatus: (status) => {
        this.update(this.changes.withConnection(this.state, status));
        if (status === 'online')
          for (const taskId of Object.keys(this.state.transcripts))
            void this.loadTranscript(taskId);
      },
    });
  }

  /** Runs a command quietly: what the office answers is the caller's alone. */
  command<N extends CommandName>(
    name: N,
    input: CommandInput<N>,
  ): Promise<Result<unknown, OfficeFailure>> {
    return this.client.command(name, input);
  }

  /** Runs a command the person asked for; when the office refuses it, every refusal listener hears why. */
  readonly run = async <N extends CommandName>(
    name: N,
    input: CommandInput<N>,
  ): Promise<Result<unknown, OfficeFailure>> => {
    const result = await this.client.command(name, input);
    const [, failure] = result;
    if (failure) for (const listener of this.refusalListeners) listener(failure);
    return result;
  };

  /** Each command the office refuses, as it is refused, for the reader to be told. */
  readonly subscribeRefusals = (listener: RefusalListener): (() => void) => {
    this.refusalListeners.add(listener);
    return () => this.refusalListeners.delete(listener);
  };

  /**
   * Starts a task. While the office reads it and finds someone for it, it shows among the starting tasks, where it can be
   * cancelled.
   */
  async startTask(task: NewTask): Promise<Result<TaskStartView, OfficeFailure>> {
    const startId = crypto.randomUUID();
    this.update(
      this.changes.withStarting(this.state, {
        startId,
        floorId: task.floorId,
        prompt: task.prompt,
        target: task.target,
        cancelling: false,
      }),
    );
    const result = await this.client.startTask({ ...task, startId });
    this.update(this.changes.withoutStarting(this.state, startId));
    return result;
  }

  async cancelStart(startId: string): Promise<void> {
    this.update(this.changes.withCancelling(this.state, startId));
    await this.client.command('tasks.cancelStart', { startId });
  }

  /** What staffing would do with a task given to a person or an agent type. */
  checkStaffing(
    input: CommandInput<'tasks.check'>,
  ): Promise<Result<StaffingCheckView, OfficeFailure>> {
    return this.client.checkStaffing(input);
  }

  async openTranscript(taskId: string): Promise<void> {
    if (this.state.transcripts[taskId]) return;
    this.update(this.changes.followTranscript(this.state, taskId));
    await this.loadTranscript(taskId);
  }

  folders(path?: string): Promise<Result<FolderListing, OfficeFailure>> {
    return this.client.folders(path);
  }

  createFolder(path: string, name: string): Promise<Result<FolderListing, OfficeFailure>> {
    return this.client.createFolder(path, name);
  }

  private async loadTranscript(taskId: string): Promise<void> {
    const [entries] = await this.client.transcript(taskId);
    if (entries) this.update(this.changes.withLoadedTranscript(this.state, taskId, entries));
  }

  private update(next: OfficeState): void {
    if (next === this.state) return;
    this.state = next;
    for (const listener of this.listeners) listener();
  }
}
