import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import type { TerminalTab } from '../../domain/models/terminal/Terminal';
import type { FloorTerminals } from '../../domain/services/terminals/FloorTerminals';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';

/** Where a task's agent stands: its floor, its name, the folder it works in. */
export type TerminalSeat = { readonly floorId: string; readonly name: string; readonly cwd: string };

/** What the terminal tools need to know of the task calling them, and how they ask the user before they type. */
export type TerminalAccess = {
  seat(taskId: string): Promise<TerminalSeat | undefined>;
  /** Asks the user, unless the task's run mode allows it; true when they allowed it. */
  approve(taskId: string, title: string, detail: string): Promise<boolean>;
};

type Terminals = Pick<FloorTerminals, 'list' | 'start' | 'numbered' | 'run' | 'read' | 'sendKeys' | 'close'>;

const tab = z.number().int().min(1).describe('The tab number, as terminal_list shows it.');

/** One line per tab, as terminal_list answers. */
export function describeTabs(tabs: readonly TerminalTab[]): string {
  if (tabs.length === 0) return 'No terminal tabs are open on this floor. Open one with terminal_open.';
  const lines = tabs.map((t) => {
    const who = t.openedBy.kind === 'you' ? 'the user' : t.openedBy.name;
    const state = t.status === 'running' ? 'running' : `ended (exit ${t.exitCode ?? '?'})`;
    return `${t.number}. ${t.title}, opened by ${who}, ${state}`;
  });
  return `Terminal tabs on this floor:\n${lines.join('\n')}`;
}

function shown(output: string, running: boolean): string {
  const text = output.trim() ? output : '(no output)';
  return running ? text : `${text}\n[The shell has ended.]`;
}

/**
 * The floor terminal, shared with the user: tabs of shells the user sees live. Listing and reading need no approval;
 * opening, typing and closing ask the user first, unless the task's run mode allows it.
 */
export function terminalTools(terminals: Terminals, access: TerminalAccess): OfficeTool[] {
  const seated = async (taskId: string): Promise<Result<TerminalSeat, ToolRefusal>> => {
    const seat = await access.seat(taskId);
    return seat ? Ok(seat) : Fail(new ToolRefusal('This task has no floor terminal.'));
  };

  const found = async (taskId: string, number: number): Promise<Result<TerminalTab, ToolRefusal>> => {
    const [seat, refusal] = await seated(taskId);
    if (refusal) return Fail(refusal);
    const open = terminals.numbered(seat.floorId, number);
    return open ? Ok(open) : Fail(new ToolRefusal(`There is no tab ${number}. See terminal_list.`));
  };

  const allowed = async (taskId: string, title: string, detail: string): Promise<Result<void, ToolRefusal>> =>
    (await access.approve(taskId, title, detail))
      ? Ok(undefined)
      : Fail(new ToolRefusal('The user did not allow it. Do not try again unless they ask.'));

  const gone = () => new ToolRefusal('That tab was closed meanwhile. See terminal_list.');

  return [
    defineTool({
      name: 'terminal_list',
      description:
        'The floor terminal tabs: number, title, who opened it, running or ended. The user sees these tabs live beside the office.',
      input: z.object({}),
      run: async ({ taskId }) => {
        const [seat, refusal] = await seated(taskId);
        return refusal ? Fail(refusal) : Ok(describeTabs(terminals.list(seat.floorId)));
      },
    }),
    defineTool({
      name: 'terminal_open',
      description:
        'Opens a new tab on the floor terminal, its shell in your working folder, and says its number. Use the terminal for ' +
        'what keeps running or what the user needs to see: a dev server, a watcher, a long build. For a quick command ' +
        'whose output only you need, use your own shell tool.',
      input: z.object({}),
      run: async ({ taskId }) => {
        const [seat, refusal] = await seated(taskId);
        if (refusal) return Fail(refusal);
        const [, denied] = await allowed(taskId, 'Open a terminal tab', seat.cwd);
        if (denied) return Fail(denied);
        const [opened, failure] = await terminals.start(
          seat.floorId,
          { kind: 'agent', taskId, name: seat.name },
          { cwd: seat.cwd },
        );
        return failure
          ? Fail(new ToolRefusal('The terminal could not start a shell.'))
          : Ok(`Opened tab ${opened.number} in ${seat.cwd}.`);
      },
    }),
    defineTool({
      name: 'terminal_run',
      description:
        'Types a command and Enter in a tab, then answers what it printed once the tab was quiet for a moment, or after ' +
        '`wait` seconds (default 20, at most 300). A server keeps running in its tab: read the tab later, stop it with ' +
        'terminal_send_keys "{ctrl-c}". Never type into a tab the user opened unless they asked you to.',
      input: z.object({
        tab,
        command: z.string().min(1).max(10000).describe('The command line to type.'),
        wait: z.number().int().min(1).max(300).optional().describe('Seconds to wait at most for it to go quiet.'),
      }),
      run: async ({ taskId }, { tab: number, command, wait }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [, denied] = await allowed(taskId, `Run in terminal tab ${number}`, command);
        if (denied) return Fail(denied);
        const [output, failure] = await terminals.run(open.id, command, wait === undefined ? undefined : wait * 1000);
        return failure ? Fail(gone()) : Ok(shown(output.output, output.running));
      },
    }),
    defineTool({
      name: 'terminal_read',
      description:
        "A tab's last lines (60 unless `lines` says more), as plain text: a server's log, a command's output.",
      input: z.object({
        tab,
        lines: z.number().int().min(1).max(2000).optional().describe('How many of the last lines to read.'),
      }),
      run: async ({ taskId }, { tab: number, lines }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [output, failure] = terminals.read(open.id, lines);
        return failure ? Fail(gone()) : Ok(shown(output.output, output.running));
      },
    }),
    defineTool({
      name: 'terminal_send_keys',
      description:
        'Types keys into a tab without Enter: plain text, or {ctrl-c} {ctrl-d} {enter} {tab} {esc} {up} {down} {left} ' +
        '{right} {backspace} {space}. Use it to stop a server, or to answer a question a command asks (add {enter}).',
      input: z.object({ tab, keys: z.string().min(1).max(10000).describe('The keys to type.') }),
      run: async ({ taskId }, { tab: number, keys }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [, denied] = await allowed(taskId, `Type into terminal tab ${number}`, keys);
        if (denied) return Fail(denied);
        const [, failure] = terminals.sendKeys(open.id, keys);
        return failure ? Fail(gone()) : Ok(`Typed into tab ${number}.`);
      },
    }),
    defineTool({
      name: 'terminal_close',
      description:
        'Closes a tab: ends its shell and everything running in it. Never close a tab the user opened unless they asked.',
      input: z.object({ tab }),
      run: async ({ taskId }, { tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [, denied] = await allowed(taskId, `Close terminal tab ${number}`, open.title);
        if (denied) return Fail(denied);
        const [, failure] = terminals.close(open.id);
        return failure ? Fail(gone()) : Ok(`Closed tab ${number}.`);
      },
    }),
  ];
}
