import type { AgentActivity } from '@cubo/contract/kernel/AgentActivity';
import type { ModelTier } from '@cubo/contract/kernel/Models';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import { Fail, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesRepository } from '../../../repositories/harnesses-repository/HarnessesRepository';
import { AgentTurnFailure } from '../../models/AgentTurnFailure';
import type { Harness } from '../../models/Harness';
import { HarnessAuthenticationFailure } from '../../models/HarnessAuthenticationFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessRules } from '../../models/HarnessRules';
import { OracleFailure } from '../../models/OracleFailure';
import type { PermissionDecision } from '../../models/PermissionPolicy';
import type { PermissionRequest } from '../../models/Task';
import { ToollessRefusedFailure } from '../../models/ToollessRefusedFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  AgentRuntime,
  type AgentSession,
  type ConnectionFailure,
  type SessionRequest,
  type TurnEnd,
  type TurnFailure,
} from '../../ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ScratchSpace } from '../../ports/ScratchSpace';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SecurityLog } from '../../ports/SecurityLog';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, FolderInspector } from '../../ports/System';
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
  /** The session opens in a scratch folder whatever `folder` and `floorId` say, so no project file reaches it. */
  readonly scratchOnly?: true;
  /** The harness's model for this tier answers, where the harness maps one and takes it; else its default model. */
  readonly tier?: ModelTier;
  /**
   * The answer counts only if its model used no tool. Every question's session is opened without tools where the harness
   * can be, and set to the mode in which the harness asks before it uses a tool, or else to its plan mode, where it has
   * one. With this, a harness that has neither, or will not be set to it, is sent nothing; a computer whose managed
   * settings refuse the session without tools gets no other; and a tool it uses or asks for, or a change to another mode,
   * cancels it and fails the question.
   */
  readonly askingMode?: true;
};

/** An answer, and what asking for it cost. */
export type OracleAnswer = {
  readonly text: string;
  /** As the harness reports them; some report none. */
  readonly tokens?: TurnTokens;
  /** The model the tier chose; none when the harness's default model answered. */
  readonly modelId?: string;
  /** From the question to its answer, opening the session included. */
  readonly ms: number;
};

/** Why the office stopped waiting; `reached` when a session that was to use no tool used one, or left its mode. */
type Stopped = 'timeout' | 'cancelled' | 'reached';

/** How a question's turn ran: its end, and the model the tier chose for it. */
type Turn = { readonly result: Result<TurnEnd, TurnFailure>; readonly modelId?: string };

type Reply = Omit<OracleAnswer, 'ms'>;

/** A director's question: its instruction may be written when its turn in the floor's line comes. */
export type FloorQuestion = Omit<OracleQuestion, 'instruction' | 'timeoutMs'> & {
  readonly floorId: string;
  readonly instruction: string | (() => Promise<string>);
};

/** How long the model has to answer: a task that waits for its triage waits at most this long. */
export const ANSWER_TIMEOUT_MS = 90_000;

/** How long a floor director has to answer a person's questions, once it is its turn. */
export const DIRECTOR_ANSWER_MS = 120_000;

/** How long a measured question's session has to cancel and close before the office stops waiting for it. */
export const CLOSE_LIMIT_MS = 5_000;

/** How long a question that may use tools waits for its session's mode to change before it is sent anyway. */
export const MODE_LIMIT_MS = 5_000;

export const ORACLE_INSTRUCTIONS =
  'You answer one short question for an office of coding agents. Use no tools and change nothing: reply only as the question asks.';

/** Why the office got no answer: a sign-in the harness needs is kept apart, so the person is told to sign in. */
export type OracleAskFailure = OracleFailure | HarnessAuthenticationFailure;

type Limited<T> = { readonly done: T } | { readonly stopped: Stopped };

/** One time limit and one cancellation over one or more waits; work is not started once either has passed. */
type Deadline = {
  within<T>(work: () => Promise<T>): Promise<Limited<T>>;
  stop(why: Stopped): void;
  end(): void;
};

/**
 * One-shot model calls the office makes for itself (naming, triage, advice): a session on the office's harness, in the
 * folder of the task or floor it is about or else in a scratch folder of its own, one prompt and one turn. The session
 * has no tools where the harness can be opened so. It is also set to ask before it uses a tool where the harness has such
 * a mode and takes it in time, and what it asks for is refused; otherwise the question is asked all the same. A harness
 * may still run some tools without asking: a question asked with `askingMode` then fails. Questions the user waits for
 * run at once, apart from each other; background ones (task names) run one at a time.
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
  /** Sessions being closed after their answer was given: the office waits for them, each for a limited time. */
  private readonly tidying = new Set<Promise<unknown>>();
  /** Aborted on shutdown: no question is asked after it, and those being asked are cancelled. */
  private readonly closing = new AbortController();
  /** Set once the computer's managed settings have refused a session without tools; only rule checks still ask for one. */
  private toollessRefused = false;

  constructor(
    private readonly runtime: AgentRuntime,
    private readonly harnesses: HarnessesRepository,
    private readonly settings: SettingsService,
    private readonly scratch: ScratchSpace,
    private readonly floors: FloorsRepository,
    private readonly folders: FolderInspector,
    private readonly clock: Clock,
    private readonly harnessRules: HarnessRules,
    private readonly securityLog: SecurityLog,
  ) {}

  ask(question: OracleQuestion): Promise<Result<string, OracleAskFailure>> {
    return this.textOf(this.run(question));
  }

  /**
   * Asks at once, as `ask` does, and says what it cost. The time limit runs from the question, so a harness slow to
   * open a session is stopped too, and a stop says which kind it was.
   */
  async askMeasured(question: OracleQuestion): Promise<Result<OracleAnswer, OracleAskFailure>> {
    const asked = Date.parse(this.clock.now());
    const [reply, failure] = await this.run(question, true);
    if (failure) return Fail(failure);
    return Ok({ ...reply, ms: Date.parse(this.clock.now()) - asked });
  }

  askInLine(question: OracleQuestion): Promise<Result<string, OracleAskFailure>> {
    const next = this.line.then(() => this.textOf(this.run(question)));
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
      return this.textOf(this.run({ ...rest, instruction, signal, timeoutMs: this.directorMs }));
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

  /**
   * Cancels the questions being asked and waits for them, for those in line, and then for the sessions still closing, to
   * end; none is asked after.
   */
  async shutdown(): Promise<void> {
    this.closing.abort();
    await Promise.all([...this.asking, this.line, ...this.floorLines.values()]);
    await Promise.all(this.tidying);
  }

  private async textOf(
    running: Promise<Result<Reply, OracleAskFailure>>,
  ): Promise<Result<string, OracleAskFailure>> {
    const [reply, failure] = await running;
    return failure ? Fail(failure) : Ok(reply.text);
  }

  private run(
    question: OracleQuestion,
    measured = false,
  ): Promise<Result<Reply, OracleAskFailure>> {
    if (this.closing.signal.aborted)
      return Promise.resolve(Fail(new OracleFailure('the office is closing')));
    const running = this.runNow(question, measured);
    this.asking.add(running);
    return running.finally(() => this.asking.delete(running));
  }

  private async runNow(
    question: OracleQuestion,
    measured: boolean,
  ): Promise<Result<Reply, OracleAskFailure>> {
    if (question.signal?.aborted) return Fail(this.stoppedFailure('cancelled', 0, measured));
    // A measured question's time runs from here; another's from its turn, once its session is open.
    const whole = measured
      ? this.deadline(this.timeOf(question), this.signalOf(question))
      : undefined;
    try {
      return await this.placed(question, whole);
    } finally {
      whole?.end();
    }
  }

  /** Finds the harness and the folder, and asks there. */
  private async placed(
    question: OracleQuestion,
    whole: Deadline | undefined,
  ): Promise<Result<Reply, OracleAskFailure>> {
    const found = await this.within(whole, () => this.placeOf(question));
    if ('stopped' in found)
      return Fail(this.stoppedFailure(found.stopped, this.timeOf(question), true));
    const [place, failure] = found.done;
    if (failure) return Fail(failure);
    const { harness, given } = place;
    if (given !== undefined) return this.answer(harness, given, question, whole);
    const making = this.scratch.create(question.kind);
    const made = await this.within(whole, () => making);
    if ('stopped' in made) {
      this.tidy(this.limited(making.then((late) => this.scratch.remove(late))));
      return Fail(this.stoppedFailure(made.stopped, this.timeOf(question), true));
    }
    const folder = made.done;
    return this.answer(harness, folder, question, whole, () => this.scratch.remove(folder));
  }

  /** The harness that answers, and the folder it is asked in unless that is a scratch one. */
  private async placeOf(
    question: OracleQuestion,
  ): Promise<Result<{ harness: Harness; given?: string }, OracleFailure>> {
    const harnessId = question.harnessId ?? this.settings.current().officeHarnessId;
    const [harness, failure] = await this.harnesses.get(harnessId);
    if (failure) return Fail(new OracleFailure('the office could not read its harnesses'));
    if (!harness) return Fail(new OracleFailure(`the harness "${harnessId}" is not registered`));
    if (question.scratchOnly) return Ok({ harness });
    const given =
      (await this.folderOnDisk(question.folder)) ?? (await this.floorFolder(question.floorId));
    return Ok({ harness, ...(given === undefined ? {} : { given }) });
  }

  /** Waits for the work within the deadline, when there is one. */
  private async within<T>(
    deadline: Deadline | undefined,
    work: () => Promise<T>,
  ): Promise<Limited<T>> {
    return deadline ? deadline.within(work) : { done: await work() };
  }

  private timeOf(question: OracleQuestion): number {
    return question.timeoutMs ?? this.timeoutMs;
  }

  private signalOf(question: OracleQuestion): AbortSignal {
    return question.signal
      ? AbortSignal.any([question.signal, this.closing.signal])
      : this.closing.signal;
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

  /**
   * Asks in `cwd`, closes the session and then leaves the folder. An unmeasured question returns when that is done; a
   * measured one returns at once, so a harness slow or unable to close never delays its answer.
   */
  private async answer(
    harness: Harness,
    cwd: string,
    question: OracleQuestion,
    whole: Deadline | undefined,
    leave: () => Promise<unknown> = async () => undefined,
  ): Promise<Result<Reply, OracleAskFailure>> {
    let ending: () => Promise<unknown> = async () => undefined;
    try {
      return await this.converse(harness, cwd, question, whole, (end) => {
        ending = end;
      });
    } finally {
      const left = ending().finally(leave);
      if (whole) this.tidy(left);
      else await left;
    }
  }

  /** One session and one turn. How its session is to be ended is handed to `endWith`. */
  private async converse(
    harness: Harness,
    cwd: string,
    question: OracleQuestion,
    whole: Deadline | undefined,
    endWith: (end: () => Promise<unknown>) => void,
  ): Promise<Result<Reply, OracleAskFailure>> {
    const measured = whole !== undefined;
    const timeoutMs = this.timeOf(question);
    let text = '';
    // The mode the session was set to, whether it then reached for a tool, and how to stop it at once when it does.
    let held: string | undefined;
    // The last mode the session reported, which may come while the change of mode is still under way.
    let reported: string | undefined;
    let reached = false;
    let stop: (() => void) | undefined;
    const reach = () => {
      if (!question.askingMode) return;
      reached = true;
      stop?.();
    };
    const opening = this.open(question, {
      harness,
      cwd,
      instructions: ORACLE_INSTRUCTIONS,
      listener: {
        onActivity: (activity) => {
          if (activity.type === 'controls') reported = activity.controls.currentModeId ?? reported;
          if (activity.type === 'message' && activity.role === 'agent') text += activity.text;
          else if (this.reachesOut(activity, held)) reach();
        },
        onReach: reach,
        onPermission: async (request) => {
          reach();
          return this.refuse(request);
        },
      },
    });
    const opened = await this.within(whole, () => opening);
    if ('stopped' in opened) {
      // Only a measured question's time runs while its session opens.
      const closedLate = this.limited(opening.then(([late]) => late?.close()));
      endWith(() => closedLate);
      return Fail(this.stoppedFailure(opened.stopped, timeoutMs, measured));
    }
    const [session, failure] = opened.done;
    if (failure) return Fail(this.signInOr(failure));
    const deadline = whole ?? this.deadline(timeoutMs, this.signalOf(question));
    stop = () => deadline.stop('reached');
    if (reached) stop();
    const ran = await this.turn(session, harness, question, deadline, (mode) => {
      // What it reported while it was opening is from before the change.
      reported = undefined;
      return () => {
        held = mode;
        if (reported !== undefined && reported !== mode) reach();
      };
    });
    deadline.end();
    // A turn that finished first is no answer either, when its session had reached for a tool.
    const turn: Limited<Turn> = reached ? { stopped: 'reached' } : ran;
    // A cancel that never answers must not keep the session from being closed.
    const close = async () => {
      if ('stopped' in turn) await this.limited(session.cancel());
      await (measured ? this.limited(session.close()) : session.close());
    };
    endWith(close);
    if ('stopped' in turn) return Fail(this.stoppedFailure(turn.stopped, timeoutMs, measured));
    const [end, turnFailure] = turn.done.result;
    if (turnFailure) return Fail(this.signInOr(turnFailure));
    // A measured answer is one the model finished: a reply cut short could read as another one.
    if (measured && end.stopReason !== 'end_turn')
      return Fail(new OracleFailure(`the model did not finish its answer (${end.stopReason})`));
    const answered = text.trim();
    if (!answered) return Fail(new OracleFailure('the model gave no answer'));
    const { modelId } = turn.done;
    return Ok({
      text: answered,
      ...(end.tokens ? { tokens: end.tokens } : {}),
      ...(modelId ? { modelId } : {}),
    });
  }

  /**
   * A session without tools that leaves the folder's settings unread, where the harness can be opened so. Where the
   * computer's managed settings refuse one without tools, a rule check fails, and any other question gets a session with
   * tools, still without the folder's settings, which `turn` sets to ask first.
   */
  private async open(
    question: OracleQuestion,
    asked: SessionRequest,
  ): Promise<Result<AgentSession, ConnectionFailure>> {
    const request: SessionRequest = { ...asked, ownSettingsOnly: true };
    if (!question.askingMode && this.toollessRefused) return this.runtime.openSession(request);
    const opened = await this.runtime.openSession({ ...request, toolless: true });
    const [, failure] = opened;
    if (!isFailure(ToollessRefusedFailure)(failure)) return opened;
    if (!this.toollessRefused) this.securityLog.toollessRefused();
    this.toollessRefused = true;
    return question.askingMode ? opened : this.runtime.openSession(request);
  }

  /** Waits for the work, its failure included, for no longer than `ms`: by default the time a session has to close. */
  private limited(work: Promise<unknown>, ms = CLOSE_LIMIT_MS): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      void work.then(done, done);
    });
  }

  /** Keeps track of work nobody waits for but shutdown; its failure is nobody's answer. */
  private tidy(work: Promise<unknown>): void {
    const tidied: Promise<unknown> = work
      .catch(() => undefined)
      .finally(() => this.tidying.delete(tidied));
    this.tidying.add(tidied);
  }

  /** The model and mode the question asks for, then its one turn; nothing is sent once the deadline has passed. */
  private async turn(
    session: AgentSession,
    harness: Harness,
    question: OracleQuestion,
    deadline: Deadline,
    setting: (mode: string) => () => void,
  ): Promise<Limited<Turn>> {
    let modelId: string | undefined;
    const wanted = question.tier ? harness.tierMap?.[question.tier] : undefined;
    if (wanted) {
      const changed = await deadline.within(() => session.setModel(wanted));
      if ('stopped' in changed) return changed;
      const [, refused] = changed.done;
      modelId = refused ? undefined : wanted;
    }
    const mode = this.askingModeOf(harness, session);
    if (mode === undefined) {
      if (question.askingMode)
        return this.unasked(
          'the harness has no mode in which it asks before it uses tools',
          modelId,
        );
    } else if (question.askingMode) {
      // Set even when the session says it is in this mode already.
      const held = setting(mode);
      const changed = await deadline.within(() => session.setMode(mode));
      if ('stopped' in changed) return changed;
      const [, refused] = changed.done;
      if (refused || session.controls.currentModeId !== mode)
        return this.unasked('the harness would not be set to ask before it uses tools', modelId);
      held();
    } else {
      // Nothing hangs on the mode here, so a harness slow to change it does not cost the answer.
      const changed = await deadline.within(() =>
        this.limited(session.setMode(mode), MODE_LIMIT_MS),
      );
      if ('stopped' in changed) return changed;
    }
    const answered = await deadline.within(() =>
      session.prompt([{ type: 'text', text: question.instruction }]),
    );
    if ('stopped' in answered) return answered;
    return { done: { result: answered.done, modelId } };
  }

  /** A turn that was never sent, because its session could not be made to ask. */
  private unasked(message: string, modelId: string | undefined): Limited<Turn> {
    return { done: { result: Fail(new AgentTurnFailure(message)), modelId } };
  }

  private askingModeOf(harness: Harness, session: AgentSession): string | undefined {
    const { modes } = session.controls;
    return (
      this.harnessRules.resolveModeId(harness, 'manual', modes) ??
      this.harnessRules.resolveModeId(harness, 'plan', modes)
    );
  }

  /** Whether an activity shows a session using a tool, or leaving the mode it was set to. */
  private reachesOut(activity: AgentActivity, held: string | undefined): boolean {
    if (activity.type === 'tool') return true;
    if (activity.type !== 'controls' || held === undefined) return false;
    const { currentModeId } = activity.controls;
    return currentModeId !== undefined && currentModeId !== held;
  }

  private stoppedFailure(stopped: Stopped, timeoutMs: number, measured: boolean): OracleFailure {
    if (stopped === 'reached')
      return new OracleFailure('the model tried to use a tool or change its mode');
    const message =
      stopped === 'timeout'
        ? `the model did not answer within ${Math.round(timeoutMs / 1000)} seconds`
        : 'the question was cancelled';
    return new OracleFailure(message, measured ? stopped : undefined);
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
    const option = request.options.find((o) => o.kind === 'reject_once');
    return option ? { outcome: 'selected', optionId: option.id } : { outcome: 'cancelled' };
  }

  private deadline(ms: number, signal: AbortSignal): Deadline {
    const ended = new AbortController();
    let over: Stopped | undefined;
    let halt: (why: Stopped) => void;
    const stopped = new Promise<{ readonly stopped: Stopped }>((resolve) => {
      halt = (why) => {
        over ??= why;
        resolve({ stopped: why });
      };
      const onAbort = () => halt('cancelled');
      const timer = setTimeout(() => halt('timeout'), ms);
      ended.signal.addEventListener('abort', () => clearTimeout(timer));
      // A question cancelled before now stops at once: an aborted signal fires no more.
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true, signal: ended.signal });
    });
    return {
      within: (work) =>
        over
          ? Promise.resolve({ stopped: over })
          : Promise.race([stopped, work().then((done) => ({ done }))]),
      stop: (why) => halt(why),
      end: () => ended.abort(),
    };
  }
}
