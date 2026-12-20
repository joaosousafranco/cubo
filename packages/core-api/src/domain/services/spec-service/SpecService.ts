import type { SpecDelta, SpecSource } from '@cubo/contract/kernel/Spec';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecRepository } from '../../../repositories/spec-repository/SpecRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorSpec } from '../../models/FloorSpec';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IntendedChanges } from '../../models/IntendedChanges';
import { InvalidSpecFailure } from '../../models/InvalidSpecFailure';
import type {
  CapabilityDraft,
  CapabilityInput,
  RequirementInput,
  SpecCapability,
} from '../../models/SpecCapability';
import type { SpecApplied, SpecChange } from '../../models/SpecChange';
import { SpecNotFoundFailure } from '../../models/SpecNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NO_SPEC, SpecText } from '../../models/SpecText';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';

type Saved = Result<SpecCapability, InvalidSpecFailure | SpecNotFoundFailure | StorageFailure>;

/** Whether a delta was written into the spec (true) or skipped (false). */
type Written = Result<boolean, StorageFailure>;

type AddDelta = Extract<SpecDelta, { readonly kind: 'add' }>;

const settled = (): void => undefined;

/** What a top-level task's lead reads under the spec's index when the task starts. */
const LEAD_LINE = 'Before you build, record how your task changes this spec with spec_intend.';

/**
 * Each floor's spec: a living description of what its product does, as capabilities with requirements and scenarios.
 * You write it, the floor's interview finds it and people propose changes from their tasks; a proposal waits for you
 * to keep it.
 */
@Injectable()
export class SpecService {
  private readonly capabilities = new Map<string, SpecCapability>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly repository: SpecRepository,
    private readonly floors: FloorsRepository,
    private readonly ids: IdGenerator,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly floorSpec: FloorSpec,
    private readonly specText: SpecText,
    private readonly intended: IntendedChanges,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [capabilities, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const capability of capabilities) this.capabilities.set(capability.id, capability);
    return Ok(undefined);
  }

  /** The capabilities of a floor, or of every floor, the newest first. */
  list(floorId?: string): SpecCapability[] {
    // Reversed first, so capabilities made at the same moment come newest first too.
    return [...this.capabilities.values()]
      .reverse()
      .filter((capability) => floorId === undefined || capability.floorId === floorId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** What the floor's spec says: its kept capabilities, never the proposals. */
  kept(floorId: string): SpecCapability[] {
    return this.list(floorId).filter((capability) => capability.kept);
  }

  /**
   * The block a task's first prompt carries: the index of its floor's kept capabilities, and for a top-level task's lead
   * the line that asks them to record how the task changes it; empty without any.
   */
  open(task: Pick<Task, 'floorId' | 'parentTaskId' | 'desk'>): string {
    const block = this.index(task.floorId);
    if (!block || task.parentTaskId || task.desk) return block;
    return `${block.trimEnd()}\n${LEAD_LINE}\n\n`;
  }

  /** The index of the floor's kept capabilities, as a block; empty without any. */
  index(floorId: string): string {
    return this.specText.indexBlock(this.kept(floorId));
  }

  /** The names of the floor's kept capabilities in one line, as the index names them; empty without any. */
  keptNames(floorId: string): string {
    return this.specText.names(this.kept(floorId));
  }

  /**
   * What a person reads of their floor's spec: the index, or one kept capability in full, found by its id or its name in
   * any case; the index when none is asked for. A proposal is not read: it is not the spec yet.
   */
  read(floorId: string, capability?: string): Result<string, SpecNotFoundFailure> {
    const kept = this.kept(floorId);
    const asked = capability?.trim() ?? '';
    if (!asked) return Ok(this.specText.indexBlock(kept).trimEnd() || NO_SPEC);
    const found = kept.find(
      (each) => each.id === asked || each.name.toLowerCase() === asked.toLowerCase(),
    );
    return found ? Ok(this.specText.capabilityText(found)) : Fail(new SpecNotFoundFailure(asked));
  }

  /** You write a capability: it is kept at once. */
  addCapability(floorId: string, input: CapabilityInput): Promise<Saved> {
    return this.serial(() =>
      this.create(floorId, { ...input, requirements: [] }, { kind: 'you' }, true),
    );
  }

  /** The interview or a person's task proposes a capability; it waits for you. */
  propose(floorId: string, draft: CapabilityDraft, source: SpecSource): Promise<Saved> {
    return this.serial(() => this.create(floorId, draft, source, false));
  }

  /** You changed a capability's name or description; a proposal you edit stays one until you keep it. */
  updateCapability(capabilityId: string, changes: Partial<CapabilityInput>): Promise<Saved> {
    return this.serial(() => this.updateCapabilityNow(capabilityId, changes));
  }

  private async updateCapabilityNow(
    capabilityId: string,
    changes: Partial<CapabilityInput>,
  ): Promise<Saved> {
    const capability = this.capabilities.get(capabilityId);
    if (!capability) return Fail(new SpecNotFoundFailure(capabilityId));
    const [read, invalid] = this.floorSpec.readCapability(
      {
        name: changes.name ?? capability.name,
        description: changes.description ?? capability.description,
      },
      this.othersOf(capability),
    );
    if (invalid) return Fail(invalid);
    return this.save({ ...capability, ...read, updatedAt: this.clock.now() });
  }

  removeCapability(
    capabilityId: string,
  ): Promise<Result<void, SpecNotFoundFailure | StorageFailure>> {
    return this.serial(() => this.removeCapabilityNow(capabilityId));
  }

  private async removeCapabilityNow(
    capabilityId: string,
  ): Promise<Result<void, SpecNotFoundFailure | StorageFailure>> {
    if (!this.capabilities.has(capabilityId)) return Fail(new SpecNotFoundFailure(capabilityId));
    const [, failure] = await this.repository.remove(capabilityId);
    if (failure) return Fail(failure);
    this.capabilities.delete(capabilityId);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  keep(capabilityId: string): Promise<Saved> {
    return this.serial(() => this.keepNow(capabilityId));
  }

  private async keepNow(capabilityId: string): Promise<Saved> {
    const capability = this.capabilities.get(capabilityId);
    if (!capability) return Fail(new SpecNotFoundFailure(capabilityId));
    return this.save({ ...capability, kept: true, updatedAt: this.clock.now() });
  }

  addRequirement(capabilityId: string, input: RequirementInput): Promise<Saved> {
    return this.serial(() => this.addRequirementNow(capabilityId, input));
  }

  private async addRequirementNow(capabilityId: string, input: RequirementInput): Promise<Saved> {
    const capability = this.capabilities.get(capabilityId);
    if (!capability) return Fail(new SpecNotFoundFailure(capabilityId));
    const [, full] = this.floorSpec.checkRoomForRequirement(capability);
    if (full) return Fail(full);
    const [read, invalid] = this.floorSpec.readRequirement(input, [], () => this.newScenarioId());
    if (invalid) return Fail(invalid);
    return this.save({
      ...capability,
      requirements: [...capability.requirements, { id: this.ids.newId('req'), ...read }],
      updatedAt: this.clock.now(),
    });
  }

  /** What it is given changes; a scenario given with its id stays that scenario, one without gets a new id. */
  updateRequirement(
    capabilityId: string,
    requirementId: string,
    changes: Partial<RequirementInput>,
  ): Promise<Saved> {
    return this.serial(() => this.updateRequirementNow(capabilityId, requirementId, changes));
  }

  private async updateRequirementNow(
    capabilityId: string,
    requirementId: string,
    changes: Partial<RequirementInput>,
  ): Promise<Saved> {
    const capability = this.capabilities.get(capabilityId);
    const requirement = capability?.requirements.find((r) => r.id === requirementId);
    if (!capability || !requirement) {
      return Fail(new SpecNotFoundFailure(capabilityId, requirementId));
    }
    const [read, invalid] = this.floorSpec.readRequirement(
      {
        title: changes.title ?? requirement.title,
        statement: changes.statement ?? requirement.statement,
        scenarios: changes.scenarios ?? requirement.scenarios,
      },
      requirement.scenarios,
      () => this.newScenarioId(),
    );
    if (invalid) return Fail(invalid);
    return this.save({
      ...capability,
      requirements: capability.requirements.map((r) =>
        r.id === requirementId ? { id: requirementId, ...read } : r,
      ),
      updatedAt: this.clock.now(),
    });
  }

  removeRequirement(capabilityId: string, requirementId: string): Promise<Saved> {
    return this.serial(() => this.removeRequirementNow(capabilityId, requirementId));
  }

  private async removeRequirementNow(capabilityId: string, requirementId: string): Promise<Saved> {
    const capability = this.capabilities.get(capabilityId);
    if (!capability?.requirements.some((r) => r.id === requirementId)) {
      return Fail(new SpecNotFoundFailure(capabilityId, requirementId));
    }
    return this.save({
      ...capability,
      requirements: capability.requirements.filter((r) => r.id !== requirementId),
      updatedAt: this.clock.now(),
    });
  }

  /**
   * Writes accepted work's intended change into the floor's spec, delta by delta, in order. A delta the spec moved past
   * is skipped unless it was picked to apply anyway; a pick on a delta still up to date counts for nothing. An added
   * requirement goes into its kept capability (by its id, else by its name) or into a new kept capability from the task;
   * a change rewrites its requirement; a removal removes it (one already gone counts as removed). A delta the spec cannot keep (a full
   * capability, a name a proposal holds) is skipped: it never fails the work that ships.
   */
  applyChange(
    floorId: string,
    change: Pick<SpecChange, 'deltas' | 'picks'>,
    source: SpecSource,
  ): Promise<Result<SpecApplied, StorageFailure>> {
    return this.serial(() => this.applyChangeNow(floorId, change, source));
  }

  private async applyChangeNow(
    floorId: string,
    { deltas, picks = {} }: Pick<SpecChange, 'deltas' | 'picks'>,
    source: SpecSource,
  ): Promise<Result<SpecApplied, StorageFailure>> {
    const outdated = new Set(this.intended.outdated(deltas, this.kept(floorId)));
    const applied: string[] = [];
    const skipped: string[] = [];
    for (const delta of deltas) {
      // A pick answers an out-of-date delta; one saved for a delta the spec no longer moved past counts for nothing.
      const skip = outdated.has(delta.id) && picks[delta.id] !== 'apply';
      const [written, failure] = skip ? Ok(false) : await this.applyDelta(floorId, delta, source);
      if (failure) return Fail(failure);
      (written ? applied : skipped).push(delta.kind === 'remove' ? delta.base.title : delta.title);
    }
    return Ok({ applied, skipped });
  }

  private async applyDelta(
    floorId: string,
    delta: SpecDelta,
    source: SpecSource,
  ): Promise<Written> {
    if (delta.kind === 'add') return this.applyAdd(floorId, delta, source);
    const capability = this.kept(floorId).find((each) =>
      each.requirements.some((r) => r.id === delta.requirementId),
    );
    if (delta.kind === 'remove') {
      if (!capability) return Ok(true);
      return this.written({
        ...capability,
        requirements: capability.requirements.filter((r) => r.id !== delta.requirementId),
        updatedAt: this.clock.now(),
      });
    }
    const requirement = capability?.requirements.find((r) => r.id === delta.requirementId);
    if (!capability || !requirement) return Ok(false);
    const [read, invalid] = this.floorSpec.readRequirement(
      delta,
      [...requirement.scenarios, ...delta.scenarios],
      () => this.newScenarioId(),
    );
    if (invalid) return Ok(false);
    return this.written({
      ...capability,
      requirements: capability.requirements.map((r) =>
        r.id === requirement.id ? { id: requirement.id, ...read } : r,
      ),
      updatedAt: this.clock.now(),
    });
  }

  private async applyAdd(floorId: string, delta: AddDelta, source: SpecSource): Promise<Written> {
    const [read, invalid] = this.floorSpec.readRequirement(delta, delta.scenarios, () =>
      this.newScenarioId(),
    );
    if (invalid) return Ok(false);
    const requirement = { id: this.ids.newId('req'), ...read };
    const kept = this.kept(floorId);
    const target =
      kept.find((capability) => capability.id === delta.capabilityId) ??
      kept.find((capability) => capability.name.toLowerCase() === delta.capability.toLowerCase());
    const now = this.clock.now();
    if (target) {
      const [, full] = this.floorSpec.checkRoomForRequirement(target);
      if (full) return Ok(false);
      return this.written({
        ...target,
        requirements: [...target.requirements, requirement],
        updatedAt: now,
      });
    }
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    const siblings = this.list(floorId);
    const [, full] = this.floorSpec.checkRoomForCapability(siblings);
    const [head, taken] = this.floorSpec.readCapability(
      { name: delta.capability, description: delta.description ?? '' },
      siblings,
    );
    if (!floor || full || taken) return Ok(false);
    return this.written({
      id: this.ids.newId('cap'),
      floorId,
      ...head,
      requirements: [requirement],
      kept: true,
      source,
      createdAt: now,
      updatedAt: now,
    });
  }

  /** A floor that closed: its spec leaves memory (its file goes with the floor's data folder). */
  removeFloor(floorId: string): Promise<void> {
    return this.serial(async () => {
      for (const capability of this.list(floorId)) this.capabilities.delete(capability.id);
    });
  }

  private async create(
    floorId: string,
    draft: CapabilityDraft,
    source: SpecSource,
    kept: boolean,
  ): Promise<Saved> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new InvalidSpecFailure('floorId', 'That floor is gone.', 'floorGone'));
    const siblings = this.list(floorId);
    const [, full] = this.floorSpec.checkRoomForCapability(siblings);
    if (full) return Fail(full);
    const [read, invalid] = this.floorSpec.readCapability(draft, siblings);
    if (invalid) return Fail(invalid);
    const [requirements, requirementsInvalid] = this.floorSpec.readRequirements(
      draft.requirements,
      () => this.newScenarioId(),
    );
    if (requirementsInvalid) return Fail(requirementsInvalid);
    const now = this.clock.now();
    return this.save({
      id: this.ids.newId('cap'),
      floorId,
      ...read,
      requirements: requirements.map((requirement) => ({
        id: this.ids.newId('req'),
        ...requirement,
      })),
      kept,
      source,
      createdAt: now,
      updatedAt: now,
    });
  }

  private othersOf(capability: SpecCapability): SpecCapability[] {
    return this.list(capability.floorId).filter((other) => other.id !== capability.id);
  }

  private newScenarioId(): string {
    return this.ids.newId('scn');
  }

  /** One change at a time: each reads what the one before it left, so none is lost or brought back. */
  private serial<T>(change: () => Promise<T>): Promise<T> {
    const run = this.queue.then(change);
    // The next change waits for this one however it ends.
    this.queue = run.then(settled, settled);
    return run;
  }

  private async save(capability: SpecCapability): Promise<Saved> {
    const [, failure] = await this.write(capability);
    return failure ? Fail(failure) : Ok(capability);
  }

  private async written(capability: SpecCapability): Promise<Written> {
    const [, failure] = await this.write(capability);
    return failure ? Fail(failure) : Ok(true);
  }

  private async write(capability: SpecCapability): Promise<Result<void, StorageFailure>> {
    const [, failure] = await this.repository.save(capability);
    if (failure) return Fail(failure);
    this.capabilities.set(capability.id, capability);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }
}
