import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { AgentType } from '../../models/agent-type/AgentType';
import { InvalidPlaybookFailure } from '../../models/playbook/failures/InvalidPlaybookFailure';
import { PlaybookNotFoundFailure } from '../../models/playbook/failures/PlaybookNotFoundFailure';
import { type Playbook, parsePlaybook } from '../../models/playbook/Playbook';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Identified, Repository } from '../../ports/Repository';
import type { Clock } from '../../ports/System';

type Kept = Result<Playbook, InvalidPlaybookFailure | StorageFailure>;

/** The library's playbooks: ways of working, each a PLAYBOOK.md, that a task can follow. */
export class PlaybookLibrary {
  private readonly playbooks = new Map<string, Playbook>();

  constructor(
    private readonly repository: Repository<Playbook>,
    private readonly agentTypes: Repository<AgentType>,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [playbooks, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const playbook of playbooks) this.playbooks.set(playbook.id, playbook);
    return Ok(undefined);
  }

  /**
   * Seeds each built-in playbook once. A seeded one is written down, so one the user removes stays removed and an edit stays
   * theirs; a built-in added in a later version is seeded then.
   */
  async seed(
    builtIns: readonly { readonly id: string; readonly text: string }[],
    seeds: Repository<Identified>,
  ): Promise<Result<void, StorageFailure>> {
    const [seeded, seedsFailure] = await seeds.list();
    if (seedsFailure) return Fail(seedsFailure);
    const done = new Set(seeded.map((seed) => seed.id));
    for (const builtIn of builtIns.filter((one) => !done.has(one.id))) {
      if (!this.playbooks.has(builtIn.id)) {
        const [playbook] = await this.read(builtIn.text);
        if (playbook) {
          const [, failure] = await this.keep({ ...playbook, builtIn: true });
          if (failure) return Fail(failure);
        }
      }
      const [, failure] = await seeds.save({ id: builtIn.id });
      if (failure) return Fail(failure);
    }
    return Ok(undefined);
  }

  /** The playbooks, by title. */
  list(): readonly Playbook[] {
    return [...this.playbooks.values()].sort((a, b) => a.title.localeCompare(b.title));
  }

  get(playbookId: string): Playbook | undefined {
    return this.playbooks.get(playbookId);
  }

  /** A new playbook from its PLAYBOOK.md; its `name` is its id, which must be free. */
  async add(text: string): Promise<Kept> {
    const [playbook, invalid] = await this.read(text);
    if (invalid) return Fail(invalid);
    if (this.playbooks.has(playbook.id)) {
      return Fail(new InvalidPlaybookFailure(`The library already has a playbook called ${playbook.id}.`));
    }
    return this.keep(playbook);
  }

  /** A playbook's new PLAYBOOK.md. Its name stays: a built-in the user edits becomes theirs. */
  async update(
    playbookId: string,
    text: string,
  ): Promise<Result<Playbook, PlaybookNotFoundFailure | InvalidPlaybookFailure | StorageFailure>> {
    const existing = this.playbooks.get(playbookId);
    if (!existing) return Fail(new PlaybookNotFoundFailure(playbookId));
    const [playbook, invalid] = await this.read(text);
    if (invalid) return Fail(invalid);
    if (playbook.id !== playbookId) {
      return Fail(
        new InvalidPlaybookFailure(`Keep the playbook's name ${playbookId}; add a new one for another name.`),
      );
    }
    return this.keep({ ...playbook, createdAt: existing.createdAt });
  }

  /** Removes a playbook; tasks that follow it keep their steps. */
  async remove(playbookId: string): Promise<Result<void, PlaybookNotFoundFailure | StorageFailure>> {
    if (!this.playbooks.has(playbookId)) return Fail(new PlaybookNotFoundFailure(playbookId));
    const [, failure] = await this.repository.remove(playbookId);
    if (failure) return Fail(failure);
    this.playbooks.delete(playbookId);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  private async read(text: string): Promise<Result<Playbook, InvalidPlaybookFailure | StorageFailure>> {
    const [types, failure] = await this.agentTypes.list();
    if (failure) return Fail(failure);
    const [manifest, invalid] = parsePlaybook(
      text,
      types.filter((type) => !type.temporary).map((type) => type.id),
    );
    if (invalid) return Fail(invalid);
    const now = this.clock.now();
    return Ok({ ...manifest, text, builtIn: false, createdAt: now, updatedAt: now });
  }

  private async keep(playbook: Playbook): Promise<Result<Playbook, StorageFailure>> {
    const [, failure] = await this.repository.save(playbook);
    if (failure) return Fail(failure);
    this.playbooks.set(playbook.id, playbook);
    this.events.publish({ type: 'office.changed' });
    return Ok(playbook);
  }
}
