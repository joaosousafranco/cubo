import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { TerminalTab } from '../../../domain/models/Terminal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorTerminals } from '../../../domain/services/floor-terminals/FloorTerminals';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type LiveAction,
  TaskTerminalAccess,
  type TerminalSeat,
} from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import { LimitRefusal } from '../office-tool/LimitRefusal';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** The most of the end of a tab's screen the rule reviewer is given: what the shell or a command is asking is there. */
export const SCREEN_CHARS = 4_000;
/** Stands before a screen whose start was left out, so the end is not taken for the whole. */
export const SCREEN_CUT = '[cut: what the tab showed before this is left out]\n';

/** A tab of the caller's, and the folder it was opened in. */
type OwnTab = TerminalTab & { readonly folder: string };

const tab = z.number().int().min(1).describe('The tab number, as terminal_list shows it.');

/**
 * The floor terminal, shared with the user: tabs of shells the user sees live. Listing and reading need no approval;
 * opening, typing and closing ask the user first, unless the task's run mode allows it. An agent reaches only the tabs
 * its own task opened: a tab the user or another task opened is refused for running, typing, reading and closing,
 * whatever the run mode.
 */
@Injectable()
export class TerminalTools extends ToolFamily {
  constructor(
    private readonly terminals: FloorTerminals,
    private readonly access: TaskTerminalAccess,
  ) {
    super();
  }

  /** One line per tab, as terminal_list answers. */
  describeTabs(tabs: readonly TerminalTab[]): string {
    if (tabs.length === 0)
      return 'No terminal tabs are open on this floor. Open one with terminal_open.';
    const lines = tabs.map((t) => {
      const who = t.openedBy.kind === 'you' ? 'the user (off limits to you)' : t.openedBy.name;
      const state = t.status === 'running' ? 'running' : `ended (exit ${t.exitCode ?? '?'})`;
      return `${t.number}. ${t.title}, opened by ${who}, ${state}`;
    });
    return `Terminal tabs on this floor:\n${lines.join('\n')}`;
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'terminal_list',
        description:
          'The floor terminal tabs: number, title, who opened it, running or ended. The user sees these tabs live beside the office.',
        input: z.object({}),
        run: async ({ taskId }) => {
          const [seat, refusal] = await this.seated(taskId);
          return refusal ? Fail(refusal) : Ok(this.describeTabs(this.terminals.list(seat.floorId)));
        },
      }),
      this.define({
        name: 'terminal_open',
        description:
          'Opens a new tab on the floor terminal, its shell in your working folder, and says its number. Use the terminal for ' +
          'what keeps running or what the user needs to see: a dev server, a watcher, a long build. For a quick command ' +
          'whose output only you need, use your own shell tool.',
        input: z.object({}),
        run: async ({ taskId }) => {
          const [seat, refusal] = await this.seated(taskId);
          if (refusal) return Fail(refusal);
          const [, denied] = await this.allowed(taskId, 'Open a terminal tab', seat.cwd, {
            tool: 'terminal_open',
            input: { folder: seat.cwd },
          });
          if (denied) return Fail(denied);
          const [opened, failure] = await this.terminals.start(
            seat.floorId,
            { kind: 'agent', taskId, name: seat.name },
            { cwd: seat.cwd },
          );
          return failure
            ? Fail(new ToolRefusal('The terminal could not start a shell.'))
            : Ok(`Opened tab ${opened.number} in ${seat.cwd}.`);
        },
      }),
      this.define({
        name: 'terminal_run',
        description:
          'Types a command and Enter in a tab, then answers what it printed once the tab was quiet for a moment, or after ' +
          '`wait` seconds (default 20, at most 300). A server keeps running in its tab: read the tab later, stop it with ' +
          'terminal_send_keys "{ctrl-c}".',
        input: z.object({
          tab,
          command: z.string().min(1).max(10000).describe('The command line to type.'),
          wait: z
            .number()
            .int()
            .min(1)
            .max(300)
            .optional()
            .describe('Seconds to wait at most for it to go quiet.'),
        }),
        run: async ({ taskId }, { tab: number, command, wait }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [, denied] = await this.allowed(
            taskId,
            `Run in terminal tab ${number}`,
            command,
            this.onTab('terminal_run', open, { command }),
          );
          if (denied) return Fail(denied);
          const [output, failure] = await this.terminals.run(
            open.id,
            command,
            wait === undefined ? undefined : wait * 1000,
          );
          return failure ? Fail(this.gone()) : Ok(this.shown(output.output, output.running));
        },
      }),
      this.define({
        name: 'terminal_read',
        description:
          "A tab's last lines (60 unless `lines` says more), as plain text: a server's log, a command's output.",
        input: z.object({
          tab,
          lines: z
            .number()
            .int()
            .min(1)
            .max(2000)
            .optional()
            .describe('How many of the last lines to read.'),
        }),
        run: async ({ taskId }, { tab: number, lines }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [output, failure] = this.terminals.read(open.id, lines);
          return failure ? Fail(this.gone()) : Ok(this.shown(output.output, output.running));
        },
      }),
      this.define({
        name: 'terminal_send_keys',
        description:
          'Types keys into a tab without Enter: plain text, or {ctrl-c} {ctrl-d} {enter} {tab} {esc} {up} {down} {left} ' +
          '{right} {backspace} {space}. Use it to stop a server, or to answer a question a command asks (add {enter}).',
        input: z.object({ tab, keys: z.string().min(1).max(10000).describe('The keys to type.') }),
        run: async ({ taskId }, { tab: number, keys }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [, denied] = await this.allowed(
            taskId,
            `Type into terminal tab ${number}`,
            keys,
            this.onTab('terminal_send_keys', open, { keys }),
          );
          if (denied) return Fail(denied);
          const [, failure] = this.terminals.sendKeys(open.id, keys);
          return failure ? Fail(this.gone()) : Ok(`Typed into tab ${number}.`);
        },
      }),
      this.define({
        name: 'terminal_close',
        description: 'Closes a tab: ends its shell and everything running in it.',
        input: z.object({ tab }),
        run: async ({ taskId }, { tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [, denied] = await this.allowed(
            taskId,
            `Close terminal tab ${number}`,
            open.title,
            this.onTab('terminal_close', open, {}),
          );
          if (denied) return Fail(denied);
          const [, failure] = this.terminals.close(open.id);
          return failure ? Fail(this.gone()) : Ok(`Closed tab ${number}.`);
        },
      }),
    ];
  }

  private async seated(taskId: string): Promise<Result<TerminalSeat, ToolRefusal>> {
    const seat = await this.access.seat(taskId);
    return seat ? Ok(seat) : Fail(new ToolRefusal('This task has no floor terminal.'));
  }

  private async found(taskId: string, number: number): Promise<Result<OwnTab, ToolRefusal>> {
    const [seat, refusal] = await this.seated(taskId);
    if (refusal) return Fail(refusal);
    const open = this.terminals.numbered(seat.floorId, number);
    if (!open) return Fail(new ToolRefusal(`There is no tab ${number}. See terminal_list.`));
    // A tab is reachable only by the task that opened it: a user's tab may hold a cached sudo or secrets, another
    // task's tab is that task's, and no run mode changes that.
    if (open.openedBy.kind === 'you')
      return Fail(new ToolRefusal("That tab is the user's; open your own with terminal_open."));
    return open.openedBy.taskId === taskId
      ? Ok({ ...open, folder: seat.cwd })
      : Fail(
          new ToolRefusal('That tab was opened by another task; open your own with terminal_open.'),
        );
  }

  /** What a tool would do in a tab, with what is known of the tab: its folder, and what it shows. */
  private onTab(tool: string, open: OwnTab, parts: Readonly<Record<string, string>>): LiveAction {
    // Every line is read, so that the one cut is the one marked.
    const [shown] = this.terminals.read(open.id, Number.MAX_SAFE_INTEGER);
    return {
      tool,
      input: {
        folder: open.folder,
        tabTitle: open.title,
        running: open.status === 'running',
        ...(shown ? { screen: this.endOf(shown.output) } : {}),
        ...parts,
      },
      ...(shown ? {} : { unread: true }),
      // The screen moves on while a request is checked: what was judged may no longer be what is there.
      again: () => this.onTab(tool, this.asItIs(open), parts),
    };
  }

  /** The tab as it is now; one that is gone runs no more. */
  private asItIs(open: OwnTab): OwnTab {
    const now = this.terminals.list().find((tab) => tab.id === open.id);
    return { ...open, ...(now ?? { status: 'exited' }) };
  }

  private endOf(screen: string): string {
    return screen.length > SCREEN_CHARS ? `${SCREEN_CUT}${screen.slice(-SCREEN_CHARS)}` : screen;
  }

  private async allowed(
    taskId: string,
    title: string,
    detail: string,
    live: LiveAction,
  ): Promise<Result<void, ToolRefusal>> {
    const { allowed, limit, unasked } = await this.access.decide(taskId, title, detail, live);
    if (allowed) return Ok(undefined);
    return Fail(
      limit === undefined
        ? new ToolRefusal(unasked ?? 'The user did not allow it. Do not try again unless they ask.')
        : new LimitRefusal(limit),
    );
  }

  private gone(): ToolRefusal {
    return new ToolRefusal('That tab was closed meanwhile. See terminal_list.');
  }

  private shown(output: string, running: boolean): string {
    const text = output.trim() ? output : '(no output)';
    return running ? text : `${text}\n[The shell has ended.]`;
  }
}
