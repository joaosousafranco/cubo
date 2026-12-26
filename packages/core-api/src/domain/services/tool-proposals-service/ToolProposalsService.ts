import { Fail, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolProposalsRepository } from '../../../repositories/tool-proposals-repository/ToolProposalsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LookAlikes } from '../../models/LookAlikes';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PackageIds } from '../../models/PackageIds';
import type { PackageRequest } from '../../models/PackageRequest';
import { ProposalRefusal } from '../../models/ProposalRefusal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ProposedPlans } from '../../models/ProposedPlans';
import type { ResolveFailure } from '../../models/ResolveFailure';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type CatalogueTool,
  PACKAGE_MANAGERS,
  type PackageManager,
  ToolCatalogue,
} from '../../models/ToolCatalogue';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolDecisionMessages } from '../../models/ToolDecisionMessages';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolNames } from '../../models/ToolNames';
import {
  MAX_EVIDENCE,
  MAX_INSTEAD,
  MAX_TOOL_PROPOSALS,
  MAX_WHY,
  type ToolProposal,
  type ToolProposalState,
} from '../../models/ToolProposal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolProposalStates } from '../../models/ToolProposalStates';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Installer } from '../../ports/Installer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import { TasksService } from '../tasks-service/TasksService';

/** What an agent names when it proposes a tool. Nothing here is a command: the office builds that itself. */
export type ToolProposalInput = {
  readonly tool: string;
  readonly why: string;
  readonly instead?: string;
  readonly evidence?: string;
  /** The package id the agent names for each manager; a catalogue tool already has its own. */
  readonly packages?: Readonly<Partial<Record<PackageManager, string>>>;
};

/** Why a proposal or a decision did not happen: the office refuses it, or cannot save it. */
export type ProposalFailure = ProposalRefusal | StorageFailure;

/** What a proposal came to: the proposal, and whether it joined one a task already made. */
export type Proposed = { readonly proposal: ToolProposal; readonly joined: boolean };

const settled = (): void => undefined;

/** What a log line shows of a name or an id that is not shaped like one: never the text, which may be anything. */
const INVALID = '(invalid)';

/**
 * The tools agents propose, and what the user decides on each. A proposal is checked, resolved by the system's installer
 * into a plan the office builds itself, and stored `pending`: nothing here installs or approves. The state moves only as
 * `ToolProposalStates` allows. Each proposal and each refusal is written to the task's record, without the agent's own
 * words, which may hold anything.
 */
@Injectable()
export class ToolProposalsService {
  private readonly proposals = new Map<string, ToolProposal>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly repository: ToolProposalsRepository,
    private readonly installer: Installer,
    private readonly catalogue: ToolCatalogue,
    private readonly toolNames: ToolNames,
    private readonly packageIds: PackageIds,
    private readonly lookAlikes: LookAlikes,
    private readonly plans: ProposedPlans,
    private readonly states: ToolProposalStates,
    private readonly journal: TaskJournal,
    private readonly ids: IdGenerator,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly decisionMessages: ToolDecisionMessages,
    @Inject(forwardRef(() => TasksService)) private readonly tasks: TasksService,
  ) {}

  /**
   * Reads the stored proposals. Each plan is checked again: it must be one `InstallPlans` builds, with its own digest. A
   * proposal that waits for a decision or an install without one is left out, and a decided one loses its plan: a file
   * someone edited never gives the office a command.
   */
  async load(): Promise<Result<void, StorageFailure>> {
    const [stored, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const proposal of stored) {
      const { plan: unchecked, ...rest } = proposal;
      const plan = this.plans.read(unchecked);
      const live = ['pending', 'approved', 'installing'].includes(proposal.state);
      if (live && !plan) continue;
      this.proposals.set(proposal.id, plan ? { ...rest, plan } : rest);
    }
    return Ok(undefined);
  }

  /** Every proposal and decline, oldest first. */
  list(): ToolProposal[] {
    return [...this.proposals.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /**
   * A person proposes a tool. A tool the user declined on this floor, a third proposal of a task, ids that are not the
   * catalogue's and a package the system's own sources do not give are refused. A tool already pending on the floor is
   * joined, with the same ids, and the stored plan stays as it was.
   */
  propose(
    taskId: string,
    input: ToolProposalInput,
    personName?: string,
  ): Promise<Result<Proposed, ProposalFailure>> {
    return this.serial(() => this.proposeNow(taskId, input, personName));
  }

  /**
   * The user approves the install the card showed. The digest is the one the card carried: a plan that is not the stored
   * one is refused, and so is a proposal that is no longer pending, so one approval is ever queued. Nothing is installed
   * and no task is told: installing comes later, and only from an approved proposal.
   */
  approve(proposalId: string, digest: string): Promise<Result<ToolProposal, ProposalFailure>> {
    return this.serial(async () => {
      const proposal = this.proposals.get(proposalId);
      if (!proposal) return Fail(new ProposalRefusal('state', 'That proposal is gone.'));
      if (proposal.state !== 'pending') {
        return Fail(
          new ProposalRefusal('state', `A ${proposal.state} proposal cannot be approved again.`),
        );
      }
      if (proposal.plan?.digest !== digest) {
        return Fail(new ProposalRefusal('digest', 'The plan changed: review it again.'));
      }
      return this.move(proposal, 'approved');
    });
  }

  /** The user keeps the tool from this task only: the agent goes on without it, and may propose it in a later task. */
  skip(proposalId: string): Promise<Result<ToolProposal, ProposalFailure>> {
    return this.serial(() => this.decide(proposalId, 'skipped'));
  }

  /** The user declines the tool for this floor: no one proposes it here again until it is allowed again. */
  decline(proposalId: string): Promise<Result<ToolProposal, ProposalFailure>> {
    return this.serial(() => this.decide(proposalId, 'declined'));
  }

  /** The user allows proposals of a declined tool again on the floor. */
  allowAgain(floorId: string, tool: string): Promise<Result<void, ProposalFailure>> {
    return this.serial(async () => {
      for (const proposal of this.list()) {
        if (
          proposal.floorId === floorId &&
          proposal.tool === tool &&
          proposal.state === 'declined'
        ) {
          const [, failure] = await this.repository.remove(proposal.id);
          if (failure) return Fail(failure);
          this.proposals.delete(proposal.id);
        }
      }
      this.events.publish({ type: 'office.changed' });
      return Ok(undefined);
    });
  }

  /** A floor is gone: its proposals and declines are forgotten. Its `tools.json` goes with the floor's data folder. */
  removeFloor(floorId: string): Promise<void> {
    return this.serial(async () => {
      for (const proposal of this.list()) {
        if (proposal.floorId === floorId) {
          await this.repository.remove(proposal.id);
          this.proposals.delete(proposal.id);
        }
      }
      this.events.publish({ type: 'office.changed' });
    });
  }

  private async decide(
    proposalId: string,
    to: Extract<ToolProposalState, 'skipped' | 'declined'>,
  ): Promise<Result<ToolProposal, ProposalFailure>> {
    const proposal = this.proposals.get(proposalId);
    if (!proposal) return Fail(new ProposalRefusal('state', 'That proposal is gone.'));
    const [moved, failure] = await this.move(proposal, to);
    if (failure) return Fail(failure);
    await this.tell(moved, to);
    return Ok(moved);
  }

  /** Tells each task that asked for the tool the user said no, in the office's own words. A task that is over is not told. */
  private async tell(proposal: ToolProposal, to: 'skipped' | 'declined'): Promise<void> {
    const text =
      to === 'skipped'
        ? this.decisionMessages.skipped(proposal.tool)
        : this.decisionMessages.declined(proposal.tool);
    for (const taskId of proposal.taskIds) await this.tasks.send(taskId, text);
  }

  /** Changes a proposal's state, only by a move `ToolProposalStates` allows. */
  private async move(
    proposal: ToolProposal,
    to: ToolProposalState,
    patch: Partial<ToolProposal> = {},
  ): Promise<Result<ToolProposal, ProposalFailure>> {
    if (!this.states.canMove(proposal.state, to)) {
      return Fail(
        new ProposalRefusal('state', `A ${proposal.state} proposal cannot become ${to}.`),
      );
    }
    return this.save({ ...proposal, ...patch, state: to, updatedAt: this.clock.now() });
  }

  private async proposeNow(
    taskId: string,
    input: ToolProposalInput,
    personName?: string,
  ): Promise<Result<Proposed, ProposalFailure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new ProposalRefusal('task-gone', 'This task is gone.'));
    const [outcome, refusal] = await this.decideProposal(task, input);
    const refused = isFailure(ProposalRefusal)(refusal) ? refusal : undefined;
    const manager = refused?.manager ?? outcome?.proposal.plan?.plan.method;
    const named = manager ? input.packages?.[manager] : undefined;
    this.log(
      task,
      personName,
      input.tool,
      manager,
      named ?? outcome?.proposal.plan?.plan.packageId,
      outcome?.proposal.plan?.command,
      this.outcomeOf(outcome, refusal, refused),
    );
    if (refusal) return Fail(refusal);
    return Ok(outcome);
  }

  private outcomeOf(
    outcome: Proposed | undefined,
    failure: ProposalFailure | undefined,
    refused: ProposalRefusal | undefined,
  ): string {
    if (refused) return `refused: ${refused.why}`;
    if (failure) return 'not saved';
    if (outcome?.joined) return 'joined';
    return outcome?.proposal.state === 'cannot-install' ? 'cannot install here' : 'proposed';
  }

  private async decideProposal(
    task: Task,
    input: ToolProposalInput,
  ): Promise<Result<Proposed, ProposalFailure>> {
    const texts = this.checkTexts(input);
    if (texts) return Fail(texts);
    const known = this.catalogue.find(input.tool);
    if (!known) {
      const [, invalid] = this.toolNames.check(input.tool);
      if (invalid) return Fail(new ProposalRefusal('tool-name', invalid.message));
    }
    const [ids, idsRefusal] = this.checkIds(input, known);
    if (idsRefusal) return Fail(idsRefusal);
    const onFloor = this.list().filter(
      (proposal) => proposal.floorId === task.floorId && proposal.tool === input.tool,
    );
    if (onFloor.some((proposal) => proposal.state === 'declined')) {
      return Fail(
        new ProposalRefusal('declined', `The user declined ${input.tool} on this floor.`),
      );
    }
    if (onFloor.some((proposal) => ['approved', 'installing'].includes(proposal.state))) {
      return Fail(
        new ProposalRefusal(
          'in-progress',
          `${input.tool} is approved and being installed: wait for it.`,
        ),
      );
    }
    const pending = onFloor.find((proposal) => proposal.state === 'pending');
    if (pending?.taskIds.includes(task.id)) return Ok({ proposal: pending, joined: true });
    if (this.proposedBy(task.id) >= MAX_TOOL_PROPOSALS) {
      return Fail(
        new ProposalRefusal(
          'limit',
          `A task proposes at most ${MAX_TOOL_PROPOSALS} tools. Carry on without ${input.tool}.`,
        ),
      );
    }
    if (pending) return this.join(pending, task.id, ids);
    return this.create(task, input, known, ids);
  }

  private checkTexts(input: ToolProposalInput): ProposalRefusal | undefined {
    const long = (text: string | undefined, max: number): boolean => (text?.length ?? 0) > max;
    if (input.why.trim().length === 0) {
      return new ProposalRefusal('text', 'Say in `why` what the tool is for in this task.');
    }
    if (
      long(input.why, MAX_WHY) ||
      long(input.instead, MAX_INSTEAD) ||
      long(input.evidence, MAX_EVIDENCE)
    ) {
      return new ProposalRefusal(
        'text',
        `Keep why to ${MAX_WHY} characters, instead to ${MAX_INSTEAD} and evidence to ${MAX_EVIDENCE}.`,
      );
    }
    return undefined;
  }

  /** The ids the agent named, each shaped as its manager's, and for a catalogue tool each the catalogue's own. */
  private checkIds(
    input: ToolProposalInput,
    known: CatalogueTool | undefined,
  ): Result<Partial<Record<PackageManager, string>>, ProposalRefusal> {
    const ids: Partial<Record<PackageManager, string>> = {};
    for (const manager of PACKAGE_MANAGERS) {
      const id = input.packages?.[manager];
      if (id === undefined) continue;
      const [checked, invalid] = this.packageIds.check(manager, id);
      if (invalid) return Fail(new ProposalRefusal('package', invalid.message, [], manager));
      if (known && known.packages[manager] !== checked) {
        return Fail(
          new ProposalRefusal(
            'id-differs',
            `${known.name} is on Cubo's list with its own ${manager} package id; the id named for it is not that one.`,
            [],
            manager,
          ),
        );
      }
      ids[manager] = checked;
    }
    return Ok(ids);
  }

  private proposedBy(taskId: string): number {
    return this.list().filter((proposal) => proposal.taskIds.includes(taskId)).length;
  }

  /** Another task asks for the tool a proposal already waits on: with the same ids it joins, and the plan is untouched. */
  private async join(
    pending: ToolProposal,
    taskId: string,
    ids: Partial<Record<PackageManager, string>>,
  ): Promise<Result<Proposed, ProposalFailure>> {
    const differs = PACKAGE_MANAGERS.some((manager) => {
      const named = ids[manager];
      return named !== undefined && named !== pending.ids[manager];
    });
    if (differs) {
      return Fail(
        new ProposalRefusal(
          'ids-differ',
          `${pending.tool} is already proposed on this floor with other package ids, and waits for the user.`,
        ),
      );
    }
    const [saved, failure] = await this.save({
      ...pending,
      taskIds: [...pending.taskIds, taskId],
      updatedAt: this.clock.now(),
    });
    if (failure) return Fail(failure);
    return Ok({ proposal: saved, joined: true });
  }

  private async create(
    task: Task,
    input: ToolProposalInput,
    known: CatalogueTool | undefined,
    ids: Partial<Record<PackageManager, string>>,
  ): Promise<Result<Proposed, ProposalFailure>> {
    const request: PackageRequest = {
      tool: input.tool,
      ids,
      ...(known ? { known } : {}),
    };
    const [resolved, failure] = await this.installer.resolve(request);
    const now = this.clock.now();
    const base: ToolProposal = {
      id: this.ids.newId('tool-proposal'),
      floorId: task.floorId,
      tool: input.tool,
      ids,
      why: input.why,
      ...(input.instead ? { instead: input.instead } : {}),
      ...(input.evidence ? { evidence: input.evidence } : {}),
      taskIds: [task.id],
      state: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    if (failure) return this.cannotInstall(base, failure);
    const named = Object.values(ids);
    const [plan, unbuilt] = this.plans.seal(
      resolved,
      this.lookAlikes.of(input.tool, [...named, resolved.plan.packageId]),
    );
    if (unbuilt)
      return Fail(new ProposalRefusal('plan', unbuilt.message, [], resolved.plan.method));
    const [saved, saveFailure] = await this.save({ ...base, plan });
    if (saveFailure) return Fail(saveFailure);
    return Ok({ proposal: saved, joined: false });
  }

  /**
   * A system with no manager the office can use, or whose manager is not there, still gets the proposal, as one that cannot
   * be installed here: the user sees the package ids to install in their own way. Any other refusal is not stored.
   */
  private async cannotInstall(
    base: ToolProposal,
    failure: ResolveFailure,
  ): Promise<Result<Proposed, ProposalFailure>> {
    if (failure.why !== 'manager-missing' && failure.why !== 'unsupported-system') {
      return Fail(new ProposalRefusal(failure.why, failure.message, failure.nearNames));
    }
    const [saved, saveFailure] = await this.move(base, 'cannot-install', {
      cannotInstall: { why: failure.why, message: failure.message, ids: failure.ids },
    });
    if (saveFailure) return Fail(saveFailure);
    return Ok({ proposal: saved, joined: false });
  }

  private async save(proposal: ToolProposal): Promise<Result<ToolProposal, StorageFailure>> {
    const [, failure] = await this.repository.save(proposal);
    if (failure) return Fail(failure);
    this.proposals.set(proposal.id, proposal);
    this.events.publish({ type: 'office.changed' });
    return Ok(proposal);
  }

  /** One line in the task's record: when, floor, task, person, tool, manager, package, command and what became of it. */
  private log(
    task: Task,
    person: string | undefined,
    tool: string,
    manager: PackageManager | undefined,
    packageId: string | undefined,
    command: string | undefined,
    outcome: string,
  ): void {
    const toolShown =
      this.catalogue.find(tool) || this.toolNames.check(tool)[1] === undefined ? tool : INVALID;
    const packageShown =
      manager && packageId && this.packageIds.check(manager, packageId)[1] === undefined
        ? packageId
        : '-';
    const parts = [
      this.clock.now(),
      `floor ${task.floorId}`,
      `task ${task.id}`,
      `person ${person ?? '-'}`,
      `tool ${toolShown}`,
      `manager ${manager ?? '-'}`,
      `package ${packageShown}`,
      `command ${command ?? '-'}`,
      outcome,
    ];
    this.journal.record(task.id, {
      type: 'notice',
      severity: outcome.startsWith('refused') ? 'warning' : 'info',
      text: `Tool proposal: ${parts.join(' · ')}`,
    });
  }

  private serial<T>(change: () => Promise<T>): Promise<T> {
    const run = this.queue.then(change);
    this.queue = run.then(settled, settled);
    return run;
  }
}
