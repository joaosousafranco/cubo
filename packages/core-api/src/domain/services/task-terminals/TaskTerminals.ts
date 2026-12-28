import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { TerminalNotFoundFailure } from '../../models/TerminalNotFoundFailure';
import type {
  AgentTerminalOutput,
  AgentTerminalRun,
  AgentTerminals,
} from '../../ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorTerminals } from '../floor-terminals/FloorTerminals';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PermissionDesk } from '../permission-desk/PermissionDesk';

/** Who a task's terminals are opened by and where. */
export type TerminalOwner = {
  readonly floorId: string;
  readonly taskId: string;
  readonly name: string;
  readonly cwd: string;
};

/**
 * The terminals agents open through the protocol: each command runs in a tab of its floor, opened by the agent, where the
 * user watches it. An agent reaches only the tabs it opened. A command the office refuses, or one the
 * person is asked about and does not allow, starts nothing.
 */
@Injectable()
export class TaskTerminals {
  constructor(
    private readonly terminals: FloorTerminals,
    private readonly permissions: PermissionDesk,
  ) {}

  /** Whether a command the task's agent started still runs in one of its terminals. */
  busy(taskId: string): boolean {
    return this.terminals
      .list()
      .some(
        (tab) =>
          tab.status === 'running' &&
          tab.openedBy.kind === 'agent' &&
          tab.openedBy.taskId === taskId,
      );
  }

  forTask(owner: TerminalOwner): AgentTerminals {
    const limits = new Map<string, number | undefined>();
    const mine = (terminalId: string): Result<string, TerminalNotFoundFailure> =>
      limits.has(terminalId) ? Ok(terminalId) : Fail(new TerminalNotFoundFailure(terminalId));
    return {
      create: async (run: AgentTerminalRun) => {
        const [, refused] = await this.permissions.checkCommand(owner.taskId, {
          title: [run.command, ...run.args].join(' '),
          ...run.words,
          env: run.env,
        });
        if (refused) return Fail(refused);
        const cwd = run.cwd ?? owner.cwd;
        const toStart = {
          command: run.command,
          args: run.args,
          env: run.env,
          cwd,
          taskFolder: owner.cwd,
          ...(run.words.caretless ? { caretless: run.words.caretless } : {}),
        };
        const [level, notAllowed] = await this.permissions.commandToStart(owner.taskId, toStart);
        if (notAllowed) return Fail(notAllowed);
        const [tab, failure] = await this.terminals.start(
          owner.floorId,
          { kind: 'agent', taskId: owner.taskId, name: owner.name },
          {
            cwd,
            command: { file: run.command, args: run.args, env: run.env },
          },
        );
        if (failure) return Fail(failure);
        this.permissions.commandStarted(owner.taskId, toStart, level);
        limits.set(tab.id, run.outputByteLimit);
        return Ok(tab.id);
      },
      output: (terminalId) => {
        const [id, notMine] = mine(terminalId);
        if (notMine) return Fail(notMine);
        const [printed, failure] = this.terminals.output(id);
        if (failure) return Fail(failure);
        const { text, cut } = this.newestBytes(printed.output, limits.get(id));
        const output: AgentTerminalOutput = {
          output: text,
          truncated: cut,
          exited: !printed.running,
          ...(printed.exitCode === undefined ? {} : { exitCode: printed.exitCode }),
        };
        return Ok(output);
      },
      waitForExit: async (terminalId) => {
        const [id, notMine] = mine(terminalId);
        if (notMine) return Fail(notMine);
        return this.terminals.exited(id);
      },
      kill: (terminalId) => {
        const [id, notMine] = mine(terminalId);
        if (notMine) return Fail(notMine);
        return this.terminals.kill(id);
      },
      release: (terminalId) => {
        const [id, notMine] = mine(terminalId);
        if (notMine) return Fail(notMine);
        limits.delete(id);
        // A tab the user already closed has nothing left to stop.
        this.terminals.kill(id);
        return Ok(undefined);
      },
    };
  }

  /** The newest part of `text` that fits in `limit` bytes of UTF-8, and whether anything was cut. */
  private newestBytes(
    text: string,
    limit: number | undefined,
  ): { readonly text: string; readonly cut: boolean } {
    if (limit === undefined || Buffer.byteLength(text) <= limit) return { text, cut: false };
    let kept = text.slice(-limit);
    while (Buffer.byteLength(kept) > limit) kept = kept.slice(1);
    return { text: kept, cut: true };
  }
}
