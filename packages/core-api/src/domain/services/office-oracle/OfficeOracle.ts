import { Fail, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesRepository } from '../../../repositories/harnesses-repository/HarnessesRepository';
import type { Harness } from '../../models/Harness';
import { HarnessAuthenticationFailure } from '../../models/HarnessAuthenticationFailure';
import { OracleFailure } from '../../models/OracleFailure';
import type { PermissionDecision } from '../../models/PermissionPolicy';
import type { PermissionRequest } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentRuntime } from '../../ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ScratchSpace } from '../../ports/ScratchSpace';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderInspector } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';

export type OracleQuestion = {
  /** What the question is about ("triage", "name"): it names the scratch folder. */
  readonly kind: string;
  readonly instruction: string;
  readonly signal?: AbortSignal;
  /** The harness that answers, when not the office's own: a floor lead answers on its agent type's. */
  readonly harnessId?: string;
  /** The floor the question is about: the session opens in its folder; without it, or when it is gone, in a scratch folder. */
  readonly floorId?: string;
  /** The folder of the task the question is about (its worktree or copy): the session opens there when it is on disk. */
  readonly folder?: string;
  /** How long the model has to answer this question, when not the office's usual time. */
  readonly timeoutMs?: number;
};

/** A director's question: its instruction may be written when its turn in the floor's line comes. */
export type FloorQuestion = Omit<OracleQuestion, 'instruction' | 'timeoutMs'> & {
  readonly floorId: string;
  readonly instruction: string | (() => Promise<string>);
};

/** How long the model has to answer: a task that waits for its triage waits at most this long. */
export const ANSWER_TIMEOUT_MS = 90_000;

/** How long a floor director has to answer a person's questions, once it is its turn. */
export const DIRECTOR_ANSWER_MS = 120_000;

export const ORACLE_INSTRUCTIONS =
  'You answer one short question for an office of coding agents. Use no tools and change nothing: reply only as the question asks.';

/** Why the office got no answer: a sign-in the harness needs is kept apart, so the person is told to sign in. */
export type OracleAskFailure = OracleFailure | HarnessAuthenticationFailure;

type Limited<T> = { readonly done: T } | { readonly stopped: 'timeout' | 'cancelled' };

/**
 * One-shot model calls the office makes for itself (naming, triage, advice): a session on the office's harness, in the
 * folder of the task or floor it is about or else in a scratch folder of its own, with every tool refused, one prompt
 * and one turn. Questions the user waits for run at once, apart from each other; background ones (task names) run one at
 * a time.
 */
@Injectable()
export class OfficeOracle {
  /** How long the model has to answer. */
  protected readonly timeoutMs: number = ANSWER_TIMEOUT_MS;
  /** How long a floor director has to answer, from the moment its question starts. */
  protected readonly directorMs: number = DIRECTOR_ANSWER_MS;
  private line: Promise<unknown> = Promise.resolve();
  /** A line of director questions per floor, apart from the office line and from each other. */
  private readonly floorLines = new Map<string, Promise<unknown>>();
  /** Questions being asked: the office cancels them and waits for them before it stops. */
  private readonly asking = new Set<Promise<unknown>>();
  /** Aborted on shutdown: no question is asked after it, and those being asked are cancelled. */
  private readonly closing = new AbortController();

  constructor(
    private readonly runtime: AgentRuntime,
    private readonly harnesses: HarnessesRepository,
    private readonly settings: SettingsService,
    private readonly scratch: ScratchSpace,
    private readonly floors: FloorsRepository,
    private readonly folders: FolderInspector,
  ) {}

  ask(question: OracleQuestion): Promise<Result<string, OracleAskFailure>> {
    return this.run(question);
  }

  askInLine(question: OracleQuestion): Promise<Result<string, OracleAskFailure>> {
    const next = this.line.then(() => this.run(question));
    this.line = next;
    return next;
  }

  /**
   * A floor director's question: one at a time per floor, on a line of its own. The director has its time from the moment
   * the question is asked, waiting in line included: a question whose time ran out in line is never opened.
   */
  askInFloorLine(question: FloorQuestion): Promise<Result<string, OracleAskFailure>> {
    const deadline = AbortSignal.timeout(this.directorMs);
    const signal = question.signal ? AbortSignal.any([question.signal, deadline]) : deadline;
    const before = this.floorLines.get(question.floorId) ?? Promise.resolve();
    const turn = async (): Promise<Result<string, OracleAskFailure>> => {
      if (signal.aborted) return Fail(new OracleFailure('the question was cancelled'));
      const { instruction: written, ...rest } = question;
      const [instruction, failure] =
        typeof written === 'string' ? Ok(written) : await this.written(written);
      if (failure) return Fail(failure);
      return this.run({ ...rest, instruction, signal, timeoutMs: this.directorMs });
    };
    // A question before that went wrong never holds the line up.
    const next = before.then(turn, turn);
    this.floorLines.set(question.floorId, next);
    return next;
  }

  /** A director's instruction, written now when it is written late; one that cannot be written is the office's failure. */
  private async written(
    instruction: () => Promise<string>,
  ): Promise<Result<string, OracleFailure>> {
    try {
      return Ok(await instruction());
    } catch {
      return Fail(new OracleFailure('the question could not be written'));
    }
  }

  /** Cancels the questions being asked and waits for them, and for those in line, to end; none is asked after. */
  async shutdown(): Promise<void> {
    this.closing.abort();
    await Promise.all([...this.asking, this.line, ...this.floorLines.values()]);
  }

  private run(question: OracleQuestion): Promise<Result<string, OracleAskFailure>> {
    if (this.closing.signal.aborted)
      return Promise.resolve(Fail(new OracleFailure('the office is closing')));
    const running = this.runNow(question);
    this.asking.add(running);
    return running.finally(() => this.asking.delete(running));
  }

  private async runNow(question: OracleQuestion): Promise<Result<string, OracleAskFailure>> {
    if (question.signal?.aborted) return Fail(new OracleFailure('the question was cancelled'));
    const harnessId = question.harnessId ?? this.settings.current().officeHarnessId;
    const [harness, failure] = await this.harnesses.get(harnessId);
    if (failure) return Fail(new OracleFailure('the office could not read its harnesses'));
    if (!harness) return Fail(new OracleFailure(`the harness "${harnessId}" is not registered`));
    const given = await this.folderOnDisk(question.folder);
    if (given !== undefined) return this.answer(harness, given, question);
    const floorFolder = await this.floorFolder(question.floorId);
    if (floorFolder !== undefined) return this.answer(harness, floorFolder, question);
    const folder = await this.scratch.create(question.kind);
    const answer = await this.answer(harness, folder, question);
    await this.scratch.remove(folder);
    return answer;
  }

  /**
   * The folder of the floor a question is about; none when it has no floor, the floor is gone or cannot be read, or its
   * folder is no longer on disk.
   */
  private async floorFolder(floorId: string | undefined): Promise<string | undefined> {
    if (floorId === undefined) return undefined;
    const [floor] = await this.floors.get(floorId);
    if (!floor) return undefined;
    return this.folderOnDisk(floor.path);
  }

  private async folderOnDisk(path: string | undefined): Promise<string | undefined> {
    if (path === undefined) return undefined;
    return (await this.folders.access(path)) === 'missing' ? undefined : path;
  }

  private async answer(
    harness: Harness,
    cwd: string,
    question: OracleQuestion,
  ): Promise<Result<string, OracleAskFailure>> {
    let reply = '';
    const [session, failure] = await this.runtime.openSession({
      harness,
      cwd,
      instructions: ORACLE_INSTRUCTIONS,
      listener: {
        onActivity: (activity) => {
          if (activity.type === 'message' && activity.role === 'agent') reply += activity.text;
        },
        onPermission: async (request) => this.refuse(request),
      },
    });
    if (failure) return Fail(this.signInOr(failure));
    const timeoutMs = question.timeoutMs ?? this.timeoutMs;
    const turn = await this.limited(
      session.prompt([{ type: 'text', text: question.instruction }]),
      timeoutMs,
      question.signal
        ? AbortSignal.any([question.signal, this.closing.signal])
        : this.closing.signal,
    );
    if ('stopped' in turn) await session.cancel();
    await session.close();
    if ('stopped' in turn) {
      return Fail(
        new OracleFailure(
          turn.stopped === 'timeout'
            ? `the model did not answer within ${Math.round(timeoutMs / 1000)} seconds`
            : 'the question was cancelled',
        ),
      );
    }
    const [, turnFailure] = turn.done;
    if (turnFailure) return Fail(this.signInOr(turnFailure));
    const text = reply.trim();
    return text ? Ok(text) : Fail(new OracleFailure('the model gave no answer'));
  }

  /**
   * A sign-in the harness needs stays one, so the person is told to sign in: when its session opens, or on the question
   * itself when its sign-in ran out; anything else is the office's own failure.
   */
  private signInOr(failure: { readonly message: string }): OracleAskFailure {
    return isFailure(HarnessAuthenticationFailure)(failure)
      ? failure
      : new OracleFailure(failure.message);
  }

  private refuse(request: Omit<PermissionRequest, 'requestedAt'>): PermissionDecision {
    const option =
      request.options.find((o) => o.kind === 'reject_once') ??
      request.options.find((o) => o.kind === 'reject_always');
    return option ? { outcome: 'selected', optionId: option.id } : { outcome: 'cancelled' };
  }

  private limited<T>(work: Promise<T>, ms: number, signal: AbortSignal): Promise<Limited<T>> {
    return new Promise((resolve) => {
      const finish = (outcome: Limited<T>) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        resolve(outcome);
      };
      const onAbort = () => finish({ stopped: 'cancelled' });
      const timer = setTimeout(() => finish({ stopped: 'timeout' }), ms);
      // A question cancelled while its session opened stops at once: an aborted signal fires no more.
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
      void work.then((done) => finish({ done }));
    });
  }
}
