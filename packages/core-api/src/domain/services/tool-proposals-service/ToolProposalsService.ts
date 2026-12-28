import type { ApproveRefusedView } from '@cubo/contract/kernel/ToolsForScripts';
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
import { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StoredToolProposals } from '../../models/StoredToolProposals';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TestedInstalls } from '../../models/TestedInstalls';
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
  APPROVAL_TTL_MS,
  type InstallRecord,
  MAX_EVIDENCE,
  MAX_INSTEAD,
  MAX_PENDING_PER_FLOOR,
  MAX_TOOL_PROPOSALS,
  MAX_WHY,
  type ShownPackage,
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
import { type DroppedProposal, ProposalLog } from '../../ports/ProposalLog';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolFinder } from '../../ports/ToolFinder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import { TasksService } from '../tasks-service/TasksService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type InstallOutcome, ToolInstalls } from '../tool-installs/ToolInstalls';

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

export { APPROVAL_TTL_MS };

/** The states *Approve install* starts from: the first decision, or an approval that did not end installed. */
const APPROVABLE: readonly ToolProposalState[] = ['pending', 'failed', 'expired', 'cancelled'];

/** What a name shown in the log line loses: control and format characters (a new line, a bidi mark), line separators, and the `·` that parts the line. */
const PERSON_STRIPPED = /[\p{Cc}\p{Cf}\u2028\u2029·]/gu;
const MAX_PERSON_SHOWN = 40;

const settled = (): void => undefined;

/** What a log line shows of a name or an id that is not shaped like one: never the text, which may be anything. */
const INVALID = '(invalid)';

/**
 * The tools agents propose, and what the user decides on each. A proposal is checked, resolved by the system's installer
 * into a plan the office builds itself, and stored `pending`: only the user approves, and only an approved plan is run.
 * The state moves only as `ToolProposalStates` allows. Each proposal and each refusal is written to the task's record,
 * without the agent's own words, which may hold anything.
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
    private readonly checked: StoredToolProposals,
    private readonly states: ToolProposalStates,
    private readonly journal: TaskJournal,
    private readonly ids: IdGenerator,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly proposalLog: ProposalLog,
    private readonly decisionMessages: ToolDecisionMessages,
    @Inject(forwardRef(() => TasksService)) private readonly tasks: TasksService,
    private readonly installs: ToolInstalls,
    private readonly tested: TestedInstalls,
    private readonly finder: ToolFinder,
  ) {}

  /**
   * Reads the stored proposals. A file is data anyone can edit, so each proposal is parsed again, and what is not one (a
   * `null`, an unknown state, a tool or ids that are not shaped as the office's, texts too long) is left out. Its plan must
   * be one `InstallPlans` builds, for its own package, with the office's digest: a proposal that waits for a decision
   * without one is left out, and a decided one loses its plan, keeping only which package its card showed. One approved
   * when the office stopped is expired, and one installing is failed: nothing here knows what became of the install. Both
   * keep their plan, so the user can approve again. A note that a tool cannot be installed, with a newer proposal of the
   * tool on its floor, is dropped: that one replaced it.
   */
  async load(): Promise<Result<void, StorageFailure>> {
    const [stored, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    const left: DroppedProposal[] = [];
    for (const entry of stored) {
      const proposal = this.checked.read(entry);
      if (!proposal) {
        // A decline that no longer passes is kept as a bare decline: dropping it would let the tool be proposed again.
        const decline = this.checked.readDecline(entry);
        if (decline) this.proposals.set(decline.id, decline);
        else left.push('not-a-proposal');
        continue;
      }
      const { plan: unchecked, ...rest } = proposal;
      const plan = this.plans.read(unchecked, {
        floorId: proposal.floorId,
        tool: proposal.tool,
        ids: proposal.ids,
      });
      const live = ['pending', 'approved', 'installing'].includes(proposal.state);
      if (live && !plan) {
        left.push('unverified-plan');
        continue;
      }
      const decided = proposal.state === 'declined' || proposal.state === 'skipped';
      const shown = decided && !plan ? this.checked.shownBy(unchecked) : undefined;
      const read = { ...rest, ...(plan ? { plan } : {}), ...(shown ? { shown } : {}) };
      this.proposals.set(read.id, read);
      if (read.state === 'approved' || read.state === 'installing') {
        const [to, why] =
          read.state === 'approved'
            ? (['expired', 'not-started'] as const)
            : (['failed', 'office-stopped'] as const);
        // Not saving is no harm: the next load does the same.
        await this.settle(read, to, { why });
      }
    }
    this.journal.onClosed((task) => void this.expireFor(task.id));
    await this.dropReplacedNotes();
    if (left.length > 0) this.proposalLog.dropped(left);
    return Ok(undefined);
  }

  /** A note whose removal from the file failed when it was replaced comes back with a restart: it is dropped again. */
  private async dropReplacedNotes(): Promise<void> {
    const all = this.list();
    for (const note of all) {
      const replaced =
        note.state === 'cannot-install' &&
        all.some(
          (other) =>
            other.floorId === note.floorId &&
            other.tool === note.tool &&
            other.createdAt > note.createdAt,
        );
      if (!replaced) continue;
      this.proposals.delete(note.id);
      // Not removing it is no harm: the next load drops it again.
      await this.repository.remove(note.id);
    }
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
   * The user approves the install the card showed, and it is queued. The digest is the one the card carried: it must be
   * the stored plan's, computed again with the office's key, else it is refused, as it is when the key cannot be read. So
   * is a proposal that is already approved, installing or done, so one approval is ever queued; one whose command the
   * person runs themselves; one on a system where installing has not been tried; and one whose package was declined on
   * the floor. `approvedAt` is the last approval the card showed, none for a first one: a card that is out of date, one
   * that does not know a later run, starts nothing. This answers once the approval is saved, not once it is installed.
   */
  approve(
    proposalId: string,
    digest: string,
    approvedAt?: string,
  ): Promise<Result<ToolProposal, ProposalFailure>> {
    return this.serial(async () => {
      const proposal = this.proposals.get(proposalId);
      if (!proposal) return Fail(new ProposalRefusal('state', 'That proposal is gone.'));
      const refused =
        this.refusedApproval(proposal) ??
        this.checkShown(proposal, digest) ??
        this.checkSeen(proposal, approvedAt);
      if (refused) return Fail(refused);
      const [approved, failure] = await this.move(proposal, 'approved', {
        install: {
          approvedAt: this.clock.now(),
          approvedVersion: String(proposal.plan?.plan.version),
        },
      });
      if (failure) return Fail(failure);
      this.installs.queue(() => this.installApproved(approved.id));
      return Ok(approved);
    });
  }

  private checkSeen(proposal: ToolProposal, approvedAt?: string): ProposalRefusal | undefined {
    return proposal.install?.approvedAt === approvedAt
      ? undefined
      : new ProposalRefusal('stale', 'This proposal changed since the card was shown.');
  }

  /** Whether *Approve install* would be accepted now, for the card to offer it. */
  approveOffered(proposal: ToolProposal): boolean {
    return proposal.plan !== undefined && this.refusedApproval(proposal) === undefined;
  }

  /** Why *Approve install* is not offered for a plan in a state that could take it, for the card to say. */
  approveRefused(proposal: ToolProposal): ApproveRefusedView | undefined {
    if (!proposal.plan || !APPROVABLE.includes(proposal.state)) return undefined;
    const why = this.refusedApproval(proposal)?.why;
    if (why === 'elevation' || why === 'system' || why === 'declined') return why;
    // With an approvable state, `state` is only ever the newer proposal's refusal.
    return why === 'state' ? 'newer' : undefined;
  }

  /**
   * A failed install that a newer proposal of the tool on its floor replaced. It waits for nothing, and a skip only
   * removes it: the newer one is where the user decides.
   */
  replaced({ state, floorId, tool, createdAt }: ToolProposal): boolean {
    return (
      state === 'failed' &&
      this.list().some(
        (other) => other.floorId === floorId && other.tool === tool && other.createdAt > createdAt,
      )
    );
  }

  /** Why a proposal cannot be approved, whatever digest is sent. */
  private refusedApproval(proposal: ToolProposal): ProposalRefusal | undefined {
    const { state, plan, floorId, tool } = proposal;
    if (!APPROVABLE.includes(state)) {
      return new ProposalRefusal(
        'state',
        `This proposal is already ${state}: it cannot be approved.`,
      );
    }
    if (plan?.elevation === 'you-run-it') {
      return new ProposalRefusal(
        'elevation',
        'You run this command yourself: the office does not run it.',
      );
    }
    if (plan && !this.tested.offers(this.finder.platform, plan.plan.method)) {
      return new ProposalRefusal(
        'system',
        'The office does not run installs on this system yet: copy the command and run it yourself.',
      );
    }
    const newer = this.list().some(
      (other) =>
        other.id !== proposal.id &&
        other.floorId === floorId &&
        other.tool === tool &&
        (['pending', 'approved', 'installing'].includes(other.state) ||
          (other.state === 'installed' && other.createdAt > proposal.createdAt)),
    );
    if (this.replaced(proposal) || (state !== 'pending' && newer)) {
      return new ProposalRefusal('state', `A newer proposal of ${tool} replaced this one.`);
    }
    return this.refusedAsDeclined(floorId, tool, this.coveredBy(proposal));
  }

  /** Installs an approved proposal when its turn comes, and tells its tasks how it ended. */
  private async installApproved(proposalId: string): Promise<void> {
    const begun = await this.serial(() => this.begin(proposalId));
    if (!begun) return;
    let ended = begun.proposal;
    if (begun.plan) {
      // Whatever throws, the approval ends: left installing it would wait for a restart.
      const outcome = await this.installs
        .run(begun.plan, () => this.serial(() => this.overdue(proposalId)))
        .catch(async (error: unknown): Promise<InstallOutcome> => {
          // A cause that cannot be told must not leave the approval installing.
          await this.installs
            .cause(error)
            .then((cause) => this.proposalLog.failed(proposalId, cause))
            .catch(settled);
          return { state: 'failed', why: 'office-error' };
        });
      const finished = await this.serial(() => this.finish(proposalId, outcome));
      // Its floor closed while it installed.
      if (!finished) return;
      ended = finished;
    }
    await this.report(ended);
  }

  /**
   * Just before the run, checks the approval again. It begins (with the plan to run) or ends here, without running: an
   * install that cannot be recorded as begun does not start. Nothing when there is no approval left to act on.
   */
  private async begin(
    proposalId: string,
  ): Promise<{ proposal: ToolProposal; plan?: ToolProposal['plan'] } | undefined> {
    const proposal = this.proposals.get(proposalId);
    if (proposal?.state !== 'approved') return undefined;
    const why = this.blockedNow(proposal);
    if (why === undefined) {
      const [installing, unsaved] = await this.move(proposal, 'installing');
      return unsaved
        ? { proposal: await this.settle(proposal, 'failed', { why: 'not-recorded' }) }
        : { proposal: installing, plan: proposal.plan };
    }
    const ends = { 'approval-expired': 'expired', declined: 'declined' } as const;
    const to = why === 'approval-expired' || why === 'declined' ? ends[why] : 'failed';
    return { proposal: await this.settle(proposal, to, { why }) };
  }

  /** Why an approval may no longer be run, or nothing when it may. */
  private blockedNow(proposal: ToolProposal): InstallRecord['why'] {
    const { install, plan, floorId } = proposal;
    const age = Date.parse(this.clock.now()) - Date.parse(String(install?.approvedAt));
    // A time that cannot be read is no approval either.
    if (!(age < APPROVAL_TTL_MS)) return 'approval-expired';
    if (this.declinedSamePackage(floorId, this.coveredBy(proposal))) return 'declined';
    if (
      plan?.elevation === 'you-run-it' ||
      (plan && !this.tested.offers(this.finder.platform, plan.plan.method))
    ) {
      return 'not-offered';
    }
    const changed = this.checkShown(proposal, String(plan?.digest));
    if (changed) return changed.why === 'key' ? 'unchecked' : 'plan-changed';
    return undefined;
  }

  private async overdue(proposalId: string): Promise<void> {
    const proposal = this.proposals.get(proposalId);
    if (proposal?.state === 'installing') {
      await this.settle(proposal, 'installing', { overdue: true });
    }
  }

  private async finish(
    proposalId: string,
    { state, ...record }: InstallOutcome,
  ): Promise<ToolProposal | undefined> {
    const proposal = this.proposals.get(proposalId);
    return proposal ? this.settle(proposal, state, record) : undefined;
  }

  /** Tells each task that asked for the tool how the approval ended, in the office's own words. A closed one is not told. */
  private async report({ tool, state, install, taskIds }: ToolProposal): Promise<void> {
    let text =
      state === 'declined'
        ? this.decisionMessages.declined(tool)
        : this.decisionMessages.notInstalled(tool);
    if (state === 'installed') {
      text = install?.unconfirmed
        ? this.decisionMessages.unconfirmed(tool)
        : this.decisionMessages.installed(tool, install?.installedVersion, install?.restartPending);
    }
    for (const taskId of taskIds) await this.tasks.send(taskId, text);
  }

  /** A task closed: an approval still waiting, whose every task is over, expires. One already installing goes on. */
  private expireFor(taskId: string): Promise<void> {
    return this.serial(async () => {
      for (const proposal of this.list()) {
        const over = proposal.taskIds.every((id) => {
          const task = this.journal.get(id);
          return !task || task.status === 'closed';
        });
        if (proposal.state === 'approved' && proposal.taskIds.includes(taskId) && over) {
          await this.settle(proposal, 'expired', { why: 'task-closed' });
        }
      }
    });
  }

  /**
   * A move of the install itself. It holds in memory even when the file cannot be written, because what happened to the
   * computer happened: the next load then ends it again.
   */
  private async settle(
    proposal: ToolProposal,
    to: ToolProposalState,
    record: Partial<InstallRecord>,
  ): Promise<ToolProposal> {
    const install = proposal.install && this.recorded(proposal.install, record);
    const next = {
      ...proposal,
      ...(install ? { install } : {}),
      state: to,
      updatedAt: this.clock.now(),
    };
    this.proposals.set(next.id, next);
    this.events.publish({ type: 'office.changed' });
    await this.repository.save(next);
    return next;
  }

  /** The record after a move. Each move says for itself whether the run is past its limit. */
  private recorded(
    { overdue: _was, ...before }: InstallRecord,
    record: Partial<InstallRecord>,
  ): InstallRecord {
    return { ...before, ...record };
  }

  /** Why the digest the card showed does not approve the stored plan, or nothing when it does. */
  private checkShown(proposal: ToolProposal, digest: string): ProposalRefusal | undefined {
    const changed = new ProposalRefusal('digest', 'The plan changed: review it again.');
    if (!proposal.plan) return changed;
    const { floorId, tool, ids } = proposal;
    const [, failure] = this.plans.check(proposal.plan, { floorId, tool, ids }, digest);
    if (isFailure(StorageFailure)(failure)) {
      return new ProposalRefusal(
        'key',
        'The office cannot read its proposal key, so it cannot check the plan.',
      );
    }
    return failure ? changed : undefined;
  }

  /** The task goes on with what the computer has: the agent checks for the tool, and may propose it in a later task. */
  skip(proposalId: string): Promise<Result<ToolProposal, ProposalFailure>> {
    return this.serial(() => this.decide(proposalId, 'skipped'));
  }

  /**
   * The user declines the tool for this floor: no one proposes it here again until it is allowed again. Every other
   * proposal of the same package that waits on the floor is declined with it, and its tasks are told.
   */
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
    if (this.replaced(proposal)) {
      // Only a skip removes it: a decline would be answered as done with nothing declined.
      return to === 'skipped'
        ? this.clear(proposal)
        : Fail(
            new ProposalRefusal('state', `A newer proposal of ${proposal.tool} replaced this one.`),
          );
    }
    const [moved, failure] = await this.move(proposal, to, this.notBegun(proposal, to));
    if (failure) return Fail(failure);
    await this.tell(moved, to);
    if (to === 'declined') {
      const [, missed] = await this.declineSamePackage(moved.floorId);
      if (missed) return Fail(missed);
    }
    return Ok(moved);
  }

  /** A queued approval declined before its install begins records why nothing ran. */
  private notBegun({ state, install }: ToolProposal, to: ToolProposalState): Partial<ToolProposal> {
    return state === 'approved' && to === 'declined' && install
      ? { install: { ...install, why: 'declined' } }
      : {};
  }

  /** Removes a replaced proposal: no task is told and no skip is kept. */
  private async clear(proposal: ToolProposal): Promise<Result<ToolProposal, ProposalFailure>> {
    const [, failure] = await this.repository.remove(proposal.id);
    if (failure) return Fail(failure);
    this.proposals.delete(proposal.id);
    this.events.publish({ type: 'office.changed' });
    return Ok(proposal);
  }

  /** Declines what still waits on the floor for a declined package. One that cannot be saved does not stop the others. */
  private async declineSamePackage(floorId: string): Promise<Result<void, ProposalFailure>> {
    let missed: ProposalFailure | undefined;
    for (const other of this.list()) {
      if (other.floorId !== floorId || !['pending', 'cannot-install'].includes(other.state)) {
        continue;
      }
      if (!this.declinedSamePackage(floorId, this.coveredBy(other))) continue;
      const [moved, failure] = await this.move(other, 'declined');
      if (failure) missed ??= failure;
      else await this.tell(moved, 'declined');
    }
    return missed ? Fail(missed) : Ok(undefined);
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
        new ProposalRefusal('state', `This proposal is ${proposal.state}: it cannot become ${to}.`),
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
    const wanted = this.packagesOf(input.tool, known, ids);
    const skipped = this.refusedAsSkipped(task, input.tool, wanted);
    if (skipped) return Fail(skipped);
    if (onFloor.some((proposal) => ['approved', 'installing'].includes(proposal.state))) {
      return Fail(
        new ProposalRefusal(
          'in-progress',
          `${input.tool} is already approved on this floor and not installed yet. Carry on without it.`,
        ),
      );
    }
    const declined = this.refusedAsDeclined(task.floorId, input.tool, wanted);
    if (declined) return Fail(declined);
    // A proposal that cannot be installed here waits too, as a note to the user: the same tool joins it, it is not made again.
    const pending = onFloor.find((proposal) =>
      ['pending', 'cannot-install'].includes(proposal.state),
    );
    const member = pending?.taskIds.includes(task.id) ?? false;
    if (!member && this.proposedBy(task.id) >= MAX_TOOL_PROPOSALS) {
      return Fail(
        new ProposalRefusal(
          'limit',
          `A task proposes at most ${MAX_TOOL_PROPOSALS} tools. Carry on without ${input.tool}.`,
        ),
      );
    }
    if (pending) {
      // The waiting proposal may name a package this task did not: a skip covers that one too.
      const skippedWaiting = this.refusedAsSkipped(task, pending.tool, this.coveredBy(pending));
      if (skippedWaiting) return Fail(skippedWaiting);
      // A note that nothing here could install is checked again: the system may have a manager for it by now.
      if (pending.state === 'cannot-install') {
        const [renewed, failure] = await this.renew(pending, task.id, known, ids);
        if (failure) return Fail(failure);
        if (renewed) return Ok({ proposal: renewed, joined: false });
      }
      return member ? Ok({ proposal: pending, joined: true }) : this.join(pending, task.id, ids);
    }
    if (this.waitingOn(task.floorId) >= MAX_PENDING_PER_FLOOR) {
      return Fail(
        new ProposalRefusal(
          'limit',
          `${MAX_PENDING_PER_FLOOR} tools already wait for the user on this floor. Carry on without ${input.tool}.`,
        ),
      );
    }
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

  private waitingOn(floorId: string): number {
    return this.list().filter(
      (proposal) =>
        proposal.floorId === floorId && ['pending', 'cannot-install'].includes(proposal.state),
    ).length;
  }

  /** The package each manager would install for a proposal: the catalogue's, the id named, or the tool's own name. */
  private packagesOf(
    tool: string,
    known: CatalogueTool | undefined,
    ids: Readonly<Partial<Record<PackageManager, string>>>,
  ): ShownPackage[] {
    const packages: ShownPackage[] = [];
    for (const manager of PACKAGE_MANAGERS) {
      const id = known ? known.packages[manager] : (ids[manager] ?? tool);
      if (id !== undefined) packages.push({ manager, id });
    }
    return packages;
  }

  /**
   * The packages a decision on a stored proposal covers: only what its card showed. With a plan, verified or not any more,
   * that is the plan's package, and Cubo's own ids for a tool on its list; an id the agent named for another manager was
   * never shown. A note that nothing can install has no plan, and its card shows the ids.
   */
  private coveredBy({ tool, ids, plan, shown }: ToolProposal): ShownPackage[] {
    const known = this.catalogue.find(tool);
    const card = plan ? { manager: plan.plan.method, id: plan.plan.packageId } : shown;
    if (!card) return this.packagesOf(tool, known, ids);
    return [card, ...(known ? this.packagesOf(tool, known, {}) : [])];
  }

  /** The first of the proposals that covers one of the packages, whatever it is called, and in whatever case: winget reads ids without it. */
  private samePackage(
    among: readonly ToolProposal[],
    wanted: readonly ShownPackage[],
  ): ToolProposal | undefined {
    return among.find((earlier) => {
      const was = this.coveredBy(earlier);
      return wanted.some((one) =>
        was.some(
          (other) =>
            other.manager === one.manager && other.id.toLowerCase() === one.id.toLowerCase(),
        ),
      );
    });
  }

  private declinedSamePackage(
    floorId: string,
    wanted: readonly ShownPackage[],
  ): ToolProposal | undefined {
    const declined = this.list().filter(
      (each) => each.floorId === floorId && each.state === 'declined',
    );
    return this.samePackage(declined, wanted);
  }

  /** The refusal of a tool already answered for this task, by its name or as the same package under another. */
  private refusedAsSkipped(
    task: Task,
    tool: string,
    wanted: readonly ShownPackage[],
  ): ProposalRefusal | undefined {
    const skipped = this.list().filter(
      (each) =>
        each.floorId === task.floorId && each.state === 'skipped' && each.taskIds.includes(task.id),
    );
    const same = skipped.find((each) => each.tool === tool) ?? this.samePackage(skipped, wanted);
    if (!same) return undefined;
    const alias = same.tool === tool ? '' : `, and ${tool} is the same package`;
    return new ProposalRefusal(
      'skipped',
      `The user answered "use what’s installed" for ${same.tool} in this task${alias}. Check whether it is on this computer, and carry on without it if it is not.`,
    );
  }

  /** The refusal of a tool that is, by another name, a package the user declined on the floor. */
  private refusedAsDeclined(
    floorId: string,
    tool: string,
    wanted: readonly ShownPackage[],
  ): ProposalRefusal | undefined {
    const same = this.declinedSamePackage(floorId, wanted);
    if (!same) return undefined;
    return new ProposalRefusal(
      'declined',
      `The user declined ${same.tool} on this floor, and ${tool} is the same package.`,
    );
  }

  private proposedBy(taskId: string): number {
    return this.list().filter((proposal) => proposal.taskIds.includes(taskId)).length;
  }

  /** Whether an id was named that the proposal waiting on the floor does not have. */
  private differs(
    pending: ToolProposal,
    ids: Readonly<Partial<Record<PackageManager, string>>>,
  ): boolean {
    return PACKAGE_MANAGERS.some((manager) => {
      const named = ids[manager];
      return named !== undefined && named !== pending.ids[manager];
    });
  }

  /**
   * Replaces a note that the tool cannot be installed by a pending proposal, when the system resolves it now. Nothing when
   * it still cannot, or when other ids are named: the note stays, and is joined or refused as any other. A note whose own
   * package the user has declined since is refused. The replacement is saved before the note is removed, so a failed save
   * loses nothing; a note that cannot be removed from the file is forgotten here and comes back only with a restart.
   */
  private async renew(
    note: ToolProposal,
    taskId: string,
    known: CatalogueTool | undefined,
    ids: Readonly<Partial<Record<PackageManager, string>>>,
  ): Promise<Result<ToolProposal | undefined, ProposalFailure>> {
    const declined = this.refusedAsDeclined(note.floorId, note.tool, this.coveredBy(note));
    if (declined) return Fail(declined);
    if (this.differs(note, ids)) return Ok(undefined);
    const [resolved, unresolved] = await this.installer.resolve({
      tool: note.tool,
      ids: note.ids,
      ...(known ? { known } : {}),
    });
    if (unresolved) return Ok(undefined);
    const [plan, unbuilt] = this.plans.seal(
      resolved,
      this.lookAlikes.of(note.tool, [...Object.values(note.ids), resolved.plan.packageId]),
      { floorId: note.floorId, tool: note.tool, ids: note.ids },
    );
    if (unbuilt) return Ok(undefined);
    const now = this.clock.now();
    const { cannotInstall: _gone, ...kept } = note;
    const [saved, failure] = await this.save({
      ...kept,
      id: this.ids.newId('tool-proposal'),
      taskIds: note.taskIds.includes(taskId) ? note.taskIds : [...note.taskIds, taskId],
      state: 'pending',
      plan,
      createdAt: now,
      updatedAt: now,
    });
    if (failure) return Fail(failure);
    await this.repository.remove(note.id);
    this.proposals.delete(note.id);
    this.events.publish({ type: 'office.changed' });
    return Ok(saved);
  }

  /**
   * Another task asks for the tool a proposal already waits on: with the same ids it joins, and the plan is untouched.
   * One whose own package was declined on the floor is not joined.
   */
  private async join(
    pending: ToolProposal,
    taskId: string,
    ids: Partial<Record<PackageManager, string>>,
  ): Promise<Result<Proposed, ProposalFailure>> {
    const declined = this.refusedAsDeclined(pending.floorId, pending.tool, this.coveredBy(pending));
    if (declined) return Fail(declined);
    if (this.differs(pending, ids)) {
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
      { floorId: task.floorId, tool: input.tool, ids },
    );
    if (unbuilt) {
      if (isFailure(StorageFailure)(unbuilt)) return Fail(unbuilt);
      return Fail(new ProposalRefusal('plan', unbuilt.message, [], resolved.plan.method));
    }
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
      `person ${this.personShown(person)}`,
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

  /** A person's name as one word of the line: no control, format or separator characters, and no longer than a name is. */
  private personShown(person: string | undefined): string {
    const clean = (person ?? '')
      .replace(PERSON_STRIPPED, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_PERSON_SHOWN);
    return clean === '' ? '-' : clean;
  }

  private serial<T>(change: () => Promise<T>): Promise<T> {
    const run = this.queue.then(change);
    this.queue = run.then(settled, settled);
    return run;
  }
}
