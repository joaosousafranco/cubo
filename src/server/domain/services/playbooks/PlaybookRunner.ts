import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { ALL_CHECKS, type TaskPlaybook } from '#shared/kernel/Playbooks';

import type { AgentType } from '../../models/agent-type/AgentType';
import type { Floor } from '../../models/floor/Floor';
import { lastReply } from '../../models/oracle/TurnReading';
import {
  gateFailed,
  gatePassed,
  movedOnByYou,
  playbookStuck,
  sentBackAgainMessage,
  sentBackByYou,
  sentBackMessage,
  stepBrief,
  stepType,
} from '../../models/playbook/Playbook';
import type { Rule, RulePlace } from '../../models/rule/Rule';
import { InvalidTaskTransitionFailure } from '../../models/task/failures/InvalidTaskTransitionFailure';
import { TaskNotFoundFailure } from '../../models/task/failures/TaskNotFoundFailure';
import { outputTail } from '../../models/task/Review';
import { isOpen, ownFolder, type Task } from '../../models/task/Task';
import type { CheckCommands } from '../../ports/CheckCommands';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { Clock } from '../../ports/System';
import { CHECK_TIMEOUT_MS } from '../review/ReviewDesk';
import type { TaskJournal } from '../tasks/TaskJournal';
import type { TaskRunner } from '../tasks/TaskRunner';
import type { MessageFailure, TasksService } from '../tasks/TasksService';

export type PlaybookFailure = TaskNotFoundFailure | InvalidTaskTransitionFailure | MessageFailure;

type CheckSource = { forPlace(place: RulePlace): readonly Pick<Rule, 'kind' | 'title' | 'text'>[] };

/** What a step's gate said: passed or not with what the checks printed, or that it could not be checked at all. */
type GateResult = { readonly passed: boolean; readonly output: string; readonly stuck?: boolean };

/**
 * Runs the playbooks tasks follow. A task stays one task with one folder: when a turn ends, the office checks the step's
 * gate (the floor's check rules it names) and moves the work on, or sends it back to the same person. A step for another
 * agent type hands the task over to a person of that type, who reads the step's brief and what the person before said; a
 * step for you, a gate that kept failing, and the end each come to you as a notice.
 */
export class PlaybookRunner {
  constructor(
    private readonly journal: Pick<TaskJournal, 'get' | 'save' | 'all' | 'transcript'>,
    private readonly rules: CheckSource,
    private readonly checks: CheckCommands,
    private readonly floors: Repository<Floor>,
    private readonly agentTypes: Repository<AgentType>,
    private readonly messages: Pick<TasksService, 'send'>,
    private readonly runner: Pick<TaskRunner, 'handOver'>,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    /** What happens once you move the last step on yourself: the work becomes a packet to review. */
    private readonly finished: (task: Task) => Promise<void>,
  ) {}

  /**
   * A turn ended. A task whose step is under way, idle with no colleague still working for it, has its gate checked; a
   * task that moved on meanwhile is left.
   */
  async turnEnded(ended: Task): Promise<void> {
    const task = this.journal.get(ended.id);
    if (task?.status !== 'idle' || task.playbook?.state !== 'running' || this.withColleagues(task.id)) return;
    const gateName = task.playbook.steps[task.playbook.step]!.gate;
    const gate = gateName ? await this.runGate(task, gateName) : undefined;
    const current = this.journal.get(task.id)!;
    if (current.turns !== task.turns || current.status !== 'idle') return;
    const playbook = current.playbook!;
    if (gate?.stuck) {
      this.block(current, playbookStuck(playbook, gate.output));
      return;
    }
    if (gate && !gate.passed) {
      const failed = gateFailed(playbook, gate.output);
      if (!failed.sendBack) {
        this.block(current, failed.playbook);
        return;
      }
      this.journal.save({ ...current, playbook: failed.playbook });
      await this.messages.send(task.id, sentBackMessage(failed.playbook, gate.output));
      return;
    }
    const [entries] = await this.journal.transcript(task.id);
    const moved = gatePassed(playbook, gate, {
      at: this.clock.now(),
      ...(current.staffId ? { staffId: current.staffId } : {}),
      handover: lastReply(entries ?? []),
    });
    await this.go(current, moved);
  }

  /** You moved the work on: your step is done, or a step whose gate kept failing goes on as it is. */
  async moveOn(taskId: string): Promise<Result<void, PlaybookFailure>> {
    const [task, failure] = this.atYou(taskId, 'move on', ['yourStep', 'blocked']);
    if (failure) return Fail(failure);
    const moved = movedOnByYou(task.playbook!, {
      at: this.clock.now(),
      ...(task.staffId ? { staffId: task.staffId } : {}),
    });
    const [, goFailure] = await this.go(task, moved);
    if (goFailure) return Fail(goFailure);
    if (moved.state === 'done') await this.finished(this.journal.get(taskId)!);
    return Ok(undefined);
  }

  /** You sent a step whose gate kept failing back to its person, with the same tries again. */
  async sendBack(taskId: string): Promise<Result<void, PlaybookFailure>> {
    const [task, failure] = this.atYou(taskId, 'send back', ['blocked']);
    if (failure) return Fail(failure);
    const playbook = task.playbook!;
    const again = sentBackByYou(playbook);
    this.journal.save({ ...task, playbook: again });
    return this.messages.send(taskId, sentBackAgainMessage(again, playbook.blockedBy!));
  }

  /** The playbook moved: the work ends, comes to you, goes on with the same person, or goes to a person of the next type. */
  private async go(task: Task, playbook: TaskPlaybook): Promise<Result<void, PlaybookFailure>> {
    this.journal.save({ ...task, playbook });
    if (playbook.state === 'done' || playbook.state === 'yourStep') {
      this.announce(task, playbook, playbook.state);
      return Ok(undefined);
    }
    const agentTypeId = stepType(playbook);
    if (agentTypeId === task.agentTypeId) return this.messages.send(task.id, stepBrief(playbook));
    const [agentType] = await this.agentTypes.get(agentTypeId);
    if (!agentType) {
      this.block(task, playbookStuck(playbook, `“${agentTypeId}” is no longer an agent type of the office.`));
      return Ok(undefined);
    }
    return this.runner.handOver(task.id, agentType);
  }

  private block(task: Task, playbook: TaskPlaybook): void {
    this.journal.save({ ...task, playbook });
    this.announce(task, playbook, 'blocked');
  }

  private announce(task: Task, playbook: TaskPlaybook, event: 'yourStep' | 'blocked' | 'done'): void {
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
      },
    });
  }

  /** The checks a gate names, each run in the task's folder: every check of the floor, or the one of that title. */
  private async runGate(task: Task, gate: string): Promise<GateResult> {
    const checks = this.rules.forPlace(task).filter((rule) => rule.kind === 'check');
    const named =
      gate === ALL_CHECKS ? checks : checks.filter((rule) => rule.title.toLowerCase() === gate.toLowerCase());
    if (named.length === 0 && gate !== ALL_CHECKS) {
      return { passed: false, stuck: true, output: `No check of the floor’s rules is called “${gate}”.` };
    }
    const [floor] = await this.floors.get(task.floorId);
    const cwd = ownFolder(task) ?? floor?.path;
    if (!cwd) return { passed: false, stuck: true, output: 'The floor of this task was removed.' };
    const lines: string[] = [];
    let passed = true;
    for (const rule of named) {
      const [, failure] = await this.checks.run(rule.text, cwd, CHECK_TIMEOUT_MS);
      passed &&= !failure;
      lines.push(failure ? `✗ ${rule.title}\n${outputTail(failure.message)}` : `✓ ${rule.title}`);
    }
    return { passed, output: lines.join('\n') || 'The floor has no checks.' };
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
    return this.journal.all().some((task) => task.parentTaskId === taskId && isOpen(task));
  }
}
