import { ALL_CHECKS, type RefusedCheck, type TaskPlaybook } from '@cubo/contract/kernel/Playbooks';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
import { InvalidTaskTransitionFailure } from '../../models/InvalidTaskTransitionFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookRules } from '../../models/PlaybookRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Review } from '../../models/Review';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TurnReading } from '../../models/TurnReading';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CheckCommands } from '../../ports/CheckCommands';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
import { PeopleLeaving } from '../people-leaving/PeopleLeaving';
import { CHECK_TIMEOUT_MS, ReviewDesk } from '../review-desk/ReviewDesk';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import { TaskRunner } from '../task-runner/TaskRunner';
import { type MessageFailure, TasksService } from '../tasks-service/TasksService';

export type PlaybookFailure = TaskNotFoundFailure | InvalidTaskTransitionFailure | MessageFailure;

/**
 * What a step's gate said: passed or not with what the checks printed, or that it could not be checked at all. With a
 * check refused, `output` is for the agent, `shown` the same without the words written for it, and `refused` why.
 */
type GateResult = {
  readonly passed: boolean;
  readonly output: string;
  readonly stuck?: boolean;
  readonly shown?: string;
  readonly refusedChecks?: readonly RefusedCheck[];
};

/**
 * Runs the playbooks tasks follow. A task stays one task with one folder: when a turn ends, the office checks the step's
 * gate (the floor's check rules it names) and moves the work on, or sends it back to the same person. A step for another
 * agent type hands the task over to a person of that type, who reads the step's brief and what the person before said; a
 * step for you, a gate that kept failing, and the end each come to you as a notice.
 */
@Injectable()
export class PlaybookRunner {
  constructor(
    private readonly journal: TaskJournal,
    private readonly rules: RulesService,
    private readonly checks: CheckCommands,
    private readonly floors: FloorsRepository,
    private readonly agentTypes: AgentTypesRepository,
    @Inject(forwardRef(() => TasksService)) private readonly messages: TasksService,
    @Inject(forwardRef(() => TaskRunner)) private readonly runner: TaskRunner,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    /** Once you move the last step on yourself, the work becomes a packet to review. */
    @Inject(forwardRef(() => ReviewDesk)) private readonly review: ReviewDesk,
    private readonly playbookRules: PlaybookRules,
    private readonly turnReading: TurnReading,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly reviewRules: Review,
    @Inject(forwardRef(() => PeopleLeaving)) private readonly leaving: PeopleLeaving,
  ) {}

  /**
   * A turn ended. A task whose step is under way, idle with no colleague still working for it, has its gate checked; a
   * task that moved on meanwhile is left.
   */
  async turnEnded(ended: Task): Promise<void> {
    const task = this.journal.get(ended.id);
    if (
      task?.status !== 'idle' ||
      task.playbook?.state !== 'running' ||
      this.withColleagues(task.id)
    )
      return;
    const gateName = task.playbook.steps[task.playbook.step]!.gate;
    const gate = gateName ? await this.runGate(task, gateName) : undefined;
    const current = this.journal.get(task.id)!;
    if (current.turns !== task.turns || current.status !== 'idle') return;
    const playbook = current.playbook!;
    if (gate?.stuck) {
      this.block(
        current,
        this.playbookRules.playbookStuck(playbook, gate.shown ?? gate.output, gate.refusedChecks),
      );
      return;
    }
    if (gate && !gate.passed) {
      const failed = this.playbookRules.gateFailed(
        playbook,
        gate.shown ?? gate.output,
        gate.refusedChecks,
      );
      if (!failed.sendBack) {
        this.block(current, failed.playbook);
        return;
      }
      this.journal.save({ ...current, playbook: failed.playbook });
      await this.messages.send(
        task.id,
        this.playbookRules.sentBackMessage(failed.playbook, gate.output),
      );
      return;
    }
    const [entries] = await this.journal.transcript(task.id);
    const moved = this.playbookRules.gatePassed(playbook, gate, {
      at: this.clock.now(),
      ...(current.staffId ? { staffId: current.staffId } : {}),
      handover: this.turnReading.lastReply(entries ?? []),
    });
    await this.go(current, moved);
  }

  /** You moved the work on: your step is done, or a step whose gate kept failing goes on as it is. */
  async moveOn(taskId: string): Promise<Result<void, PlaybookFailure>> {
    const [task, failure] = this.atYou(taskId, 'move on', ['yourStep', 'blocked']);
    if (failure) return Fail(failure);
    const moved = this.playbookRules.movedOnByYou(task.playbook!, {
      at: this.clock.now(),
      ...(task.staffId ? { staffId: task.staffId } : {}),
    });
    const [, goFailure] = await this.go(task, moved);
    if (goFailure) return Fail(goFailure);
    if (moved.state === 'done') await this.review.turnEnded(this.journal.get(taskId)!);
    return Ok(undefined);
  }

  /** You sent a step whose gate kept failing back to its person, with the same tries again. */
  async sendBack(taskId: string): Promise<Result<void, PlaybookFailure>> {
    const [task, failure] = this.atYou(taskId, 'send back', ['blocked']);
    if (failure) return Fail(failure);
    const playbook = task.playbook!;
    const again = this.playbookRules.sentBackByYou(playbook);
    this.journal.save({ ...task, playbook: again });
    return this.messages.send(
      taskId,
      this.playbookRules.sentBackAgainMessage(again, playbook.blockedBy!, playbook.refusedChecks),
    );
  }

  /** The playbook moved: the work ends, comes to you, goes on with the same person, or goes to a person of the next type. */
  private async go(task: Task, playbook: TaskPlaybook): Promise<Result<void, PlaybookFailure>> {
    this.journal.save({ ...task, playbook });
    if (playbook.state === 'done' || playbook.state === 'yourStep') {
      this.announce(task, playbook, playbook.state);
      return Ok(undefined);
    }
    const agentTypeId = this.playbookRules.stepType(playbook);
    if (agentTypeId === task.agentTypeId)
      return this.messages.send(task.id, this.playbookRules.stepBrief(playbook));
    const [agentType] = await this.agentTypes.get(agentTypeId);
    if (!agentType) {
      this.block(
        task,
        this.playbookRules.playbookStuck(
          playbook,
          `“${agentTypeId}” is no longer an agent type of the office.`,
        ),
      );
      return Ok(undefined);
    }
    const handed = await this.runner.handOver(task.id, agentType);
    // The person whose step ended no longer holds the task: one the office hired leaves unless other work keeps them.
    await this.leaving.sweep(task.floorId);
    return handed;
  }

  private block(task: Task, playbook: TaskPlaybook): void {
    this.journal.save({ ...task, playbook });
    this.announce(task, playbook, 'blocked');
  }

  private announce(
    task: Task,
    playbook: TaskPlaybook,
    event: 'yourStep' | 'blocked' | 'done',
  ): void {
    this.events.publish({
      type: 'notice',
      notice: {
        kind: 'playbook',
        event,
        taskId: task.id,
        title: task.title,
        ...(task.staffId ? { staffId: task.staffId } : {}),
        playbook: playbook.title,
        step: playbook.steps[playbook.step]!.title,
        ...(event === 'blocked' && playbook.refusedChecks
          ? { refusedChecks: playbook.refusedChecks.map((each) => each.check) }
          : {}),
      },
    });
  }

  /** The checks a gate names, each run in the task's folder: every check of the floor, or the one of that title. */
  private async runGate(task: Task, gate: string): Promise<GateResult> {
    const checks = this.rules.forPlace(task).filter((rule) => rule.kind === 'check');
    const named =
      gate === ALL_CHECKS
        ? checks
        : checks.filter((rule) => rule.title.toLowerCase() === gate.toLowerCase());
    if (named.length === 0 && gate !== ALL_CHECKS) {
      return {
        passed: false,
        stuck: true,
        output: `No check of the floor’s rules is called “${gate}”.`,
      };
    }
    const [floor] = await this.floors.get(task.floorId);
    const cwd = this.taskLifecycle.ownFolder(task) ?? floor?.path;
    if (!cwd) return { passed: false, stuck: true, output: 'The floor of this task was removed.' };
    const lines: string[] = [];
    const shown: string[] = [];
    const refusedChecks: RefusedCheck[] = [];
    let failedRun = false;
    for (const rule of named) {
      // A check the office refuses does not start, and has not passed.
      const refused = this.rules.lineRefusal(task, rule.text);
      const failed = refused
        ? undefined
        : (await this.checks.run(rule.text, cwd, CHECK_TIMEOUT_MS))[1]?.message;
      failedRun ||= failed !== undefined;
      if (refused) refusedChecks.push({ check: rule.title, why: refused.refusal });
      const why = refused?.explanation ?? failed;
      if (why === undefined) {
        lines.push(`✓ ${rule.title}`);
        shown.push(`✓ ${rule.title}`);
        continue;
      }
      lines.push(`✗ ${rule.title}\n${this.reviewRules.outputTail(why)}`);
      shown.push(
        refused ? `✗ ${rule.title}` : `✗ ${rule.title}\n${this.reviewRules.outputTail(why)}`,
      );
    }
    const output = lines.join('\n') || 'The floor has no checks.';
    if (refusedChecks.length === 0) return { passed: !failedRun, output };
    // Refused with nothing that ran failing: sending the work back could not help, so it comes to you.
    return { passed: false, output, shown: shown.join('\n'), refusedChecks, stuck: !failedRun };
  }

  private atYou(
    taskId: string,
    action: string,
    states: readonly TaskPlaybook['state'][],
  ): Result<Task, TaskNotFoundFailure | InvalidTaskTransitionFailure> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const state = task.playbook?.state;
    if (task.status !== 'idle' || !state || !states.includes(state)) {
      return Fail(new InvalidTaskTransitionFailure(taskId, task.status, action));
    }
    return Ok(task);
  }

  private withColleagues(taskId: string): boolean {
    return this.journal
      .all()
      .some((task) => task.parentTaskId === taskId && this.taskLifecycle.isOpen(task));
  }
}
