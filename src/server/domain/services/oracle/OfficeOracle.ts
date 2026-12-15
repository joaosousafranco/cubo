import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { Harness } from '../../models/harness/Harness';
import { OracleFailure } from '../../models/oracle/failures/OracleFailure';
import type { PermissionDecision } from '../../models/task/PermissionPolicy';
import type { PermissionRequest } from '../../models/task/Task';
import type { AgentRuntime } from '../../ports/AgentRuntime';
import type { Repository } from '../../ports/Repository';
import type { ScratchSpace } from '../../ports/ScratchSpace';
import type { SettingsProvider } from '../tasks/TaskRunner';

export type OracleQuestion = {
  /** What the question is about ("triage", "name"): it names the scratch folder. */
  readonly kind: string;
  readonly instruction: string;
  readonly signal?: AbortSignal;
  /** The harness that answers, when not the office's own: a floor lead answers on its agent type's. */
  readonly harnessId?: string;
};

/** How long the model has to answer: a task that waits for its triage waits at most this long. */
export const ANSWER_TIMEOUT_MS = 90_000;

export const ORACLE_INSTRUCTIONS =
  'You answer one short question for an office of coding agents. Use no tools and change nothing: reply only as the question asks.';

type Limited<T> = { readonly done: T } | { readonly stopped: 'timeout' | 'cancelled' };

/**
 * One-shot model calls the office makes for itself (naming, triage, advice): a session on the office's harness, in a scratch
 * folder of its own, with every tool refused, one prompt and one turn. Questions the user waits for run at once, apart from
 * each other; background ones (task names) run one at a time.
 */
export class OfficeOracle {
  private line: Promise<unknown> = Promise.resolve();
  /** Aborted when the office stops: what it asks then is cancelled. */
  private readonly stopping = new AbortController();
  private readonly running = new Set<Promise<unknown>>();

  constructor(
    private readonly runtime: AgentRuntime,
    private readonly harnesses: Repository<Harness>,
    private readonly settings: SettingsProvider,
    private readonly scratch: ScratchSpace,
    private readonly timeoutMs = ANSWER_TIMEOUT_MS,
  ) {}

  ask(question: OracleQuestion): Promise<Result<string, OracleFailure>> {
    return this.run(question);
  }

  askInLine(question: OracleQuestion): Promise<Result<string, OracleFailure>> {
    const next = this.line.then(() => this.run(question));
    this.line = next;
    return next;
  }

  /**
   * Cancels the questions being answered and waits until their sessions are closed and their folders gone; from then on
   * every question fails at once, with no session and no folder.
   */
  async shutdown(): Promise<void> {
    this.stopping.abort();
    await Promise.all([...this.running]);
  }

  private async run(question: OracleQuestion): Promise<Result<string, OracleFailure>> {
    const running = this.runOnce(question);
    this.running.add(running);
    const answer = await running;
    this.running.delete(running);
    return answer;
  }

  private async runOnce(question: OracleQuestion): Promise<Result<string, OracleFailure>> {
    if (question.signal?.aborted) return Fail(new OracleFailure('the question was cancelled'));
    if (this.stopping.signal.aborted) return Fail(new OracleFailure('the office is stopping'));
    const harnessId = question.harnessId ?? this.settings.current().officeHarnessId;
    const [harness, failure] = await this.harnesses.get(harnessId);
    if (failure) return Fail(new OracleFailure('the office could not read its harnesses'));
    if (!harness) return Fail(new OracleFailure(`the harness "${harnessId}" is not registered`));
    const folder = await this.scratch.create(question.kind);
    const signal = question.signal ? AbortSignal.any([question.signal, this.stopping.signal]) : this.stopping.signal;
    const answer = await this.answer(harness, folder, question.instruction, signal);
    await this.scratch.remove(folder);
    return answer;
  }

  private async answer(
    harness: Harness,
    cwd: string,
    instruction: string,
    signal: AbortSignal,
  ): Promise<Result<string, OracleFailure>> {
    let reply = '';
    const [session, failure] = await this.runtime.openSession({
      harness,
      cwd,
      instructions: ORACLE_INSTRUCTIONS,
      listener: {
        onActivity: (activity) => {
          if (activity.type === 'message' && activity.role === 'agent') reply += activity.text;
        },
        onPermission: async (request) => refuse(request),
      },
    });
    if (failure) return Fail(new OracleFailure(failure.message));
    const turn = await limited(session.prompt([{ type: 'text', text: instruction }]), this.timeoutMs, signal);
    if ('stopped' in turn) await session.cancel();
    await session.close();
    if ('stopped' in turn) {
      return Fail(
        new OracleFailure(
          turn.stopped === 'timeout'
            ? `the model did not answer within ${Math.round(this.timeoutMs / 1000)} seconds`
            : 'the question was cancelled',
        ),
      );
    }
    const [, turnFailure] = turn.done;
    if (turnFailure) return Fail(new OracleFailure(turnFailure.message));
    const text = reply.trim();
    return text ? Ok(text) : Fail(new OracleFailure('the model gave no answer'));
  }
}

function refuse(request: Omit<PermissionRequest, 'requestedAt'>): PermissionDecision {
  const option =
    request.options.find((o) => o.kind === 'reject_once') ?? request.options.find((o) => o.kind === 'reject_always');
  return option ? { outcome: 'selected', optionId: option.id } : { outcome: 'cancelled' };
}

function limited<T>(work: Promise<T>, ms: number, signal: AbortSignal): Promise<Limited<T>> {
  return new Promise((resolve) => {
    const finish = (outcome: Limited<T>) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      resolve(outcome);
    };
    const onAbort = () => finish({ stopped: 'cancelled' });
    const timer = setTimeout(() => finish({ stopped: 'timeout' }), ms);
    // Cancelled while its session opened: an abort that already happened fires no event.
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    void work.then((done) => finish({ done }));
  });
}
