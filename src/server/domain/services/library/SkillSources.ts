import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { InvalidSkillFailure } from '../../models/library/failures/InvalidSkillFailure';
import { InvalidSkillSourceFailure } from '../../models/library/failures/InvalidSkillSourceFailure';
import { SkillSourceFailure } from '../../models/library/failures/SkillSourceFailure';
import { SkillSourceNotFoundFailure } from '../../models/library/failures/SkillSourceNotFoundFailure';
import { registryEntries, repositoryLink } from '../../models/library/RegistryPage';
import {
  type RepositoryAgentType,
  type RepositorySkill,
  repositoryAgentTypes,
  repositorySkills,
  skillNamed,
} from '../../models/library/RepositorySkills';
import type { SkillFile } from '../../models/library/Skill';
import {
  type SkillSource,
  type SkillSourceKind,
  type SourceSkill,
  type SourceSync,
  skillSourceFrom,
  sourceNameFrom,
  sourceRefFrom,
} from '../../models/library/SkillSource';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { SkillSourceReader } from '../../ports/SkillSourceReader';
import type { Clock, IdGenerator } from '../../ports/System';
import type { RegistryTypes } from '../agent-types/AgentTypesService';
import type { SkillLibrary } from './SkillLibrary';

type Found = { readonly skill: RepositorySkill; readonly url: string };
type RepositoryRead = { readonly skills: readonly RepositorySkill[]; readonly types: readonly RepositoryAgentType[] };

/**
 * The office's agent types, as skill sources need them: the titles it has, saving an AGENT.md as a new type, and a
 * registry's types as its syncs bring them.
 */
export type SourceAgentTypes = {
  titles(): Promise<readonly string[]>;
  save(text: string): Promise<Result<{ readonly id: string }, Failure>>;
  mirror(
    registry: string,
    manifests: readonly string[],
    floors?: readonly string[],
  ): Promise<Result<RegistryTypes, Failure>>;
  refloor(registry: string, floors?: readonly string[]): Promise<Result<void, Failure>>;
  forget(registry: string): Promise<Result<void, Failure>>;
};

/** What the user gives besides a source's address. A pin and sync at start are a git source's. */
export type SourceOptions = {
  readonly name?: string;
  readonly ref?: string;
  readonly syncAtStart?: boolean;
  /** The floor it is added on, the only one it is on; left out, every floor. */
  readonly floorId?: string;
};

/** What the user changes of a source: `null` clears a name, a pin, or the floors (then it is on every floor). */
export type SourceChanges = {
  readonly name?: string | null;
  readonly ref?: string | null;
  readonly syncAtStart?: boolean;
  readonly floors?: readonly string[] | null;
};

type Library = Pick<SkillLibrary, 'add' | 'get' | 'mirror' | 'refloor' | 'forget'>;
type Browsed = Result<readonly SourceSkill[], SkillSourceNotFoundFailure | SkillSourceFailure>;
type Installed = Result<
  { readonly id: string },
  SkillSourceNotFoundFailure | SkillSourceFailure | InvalidSkillFailure | Failure
>;

const SAVE_TYPES_FAILED = 'The office could not save the agent types it brought.';
const STOPPED = 'The office stopped while it synced.';

/** A repository read a moment ago is read again only after this long. */
export const REPOSITORY_FRESH_MS = 10 * 60 * 1000;

/**
 * The places the library installs skills from: registry sites, whose pages list skills that live in git repositories, and
 * git repositories themselves. The user browses a source's skills and installs the ones they want; the library keeps
 * each one's SKILL.md.
 */
export class SkillSources {
  private readonly sources = new Map<string, SkillSource>();
  private readonly read = new Map<string, RepositoryRead & { readonly at: number }>();

  constructor(
    private readonly repository: Repository<SkillSource>,
    private readonly reader: SkillSourceReader,
    private readonly library: Library,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly agentTypes?: SourceAgentTypes,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [sources, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const source of sources) {
      const stopped = source.sync?.state === 'syncing';
      this.sources.set(
        source.id,
        stopped ? { ...source, sync: { ...source.sync!, state: 'failed', message: STOPPED } } : source,
      );
    }
    return Ok(undefined);
  }

  /** The sources, oldest first. */
  list(): readonly SkillSource[] {
    return [...this.sources.values()].sort((a, b) => a.addedAt.localeCompare(b.addedAt));
  }

  async add(
    kind: SkillSourceKind,
    url: string,
    options: SourceOptions = {},
  ): Promise<Result<SkillSource, InvalidSkillSourceFailure | StorageFailure>> {
    const [made, invalid] = skillSourceFrom({ id: this.ids.newId(), kind, url, now: this.clock.now() });
    if (invalid) return Fail(invalid);
    if (this.list().some((each) => each.url === made.url)) {
      return Fail(new InvalidSkillSourceFailure(`The library already has the source ${made.url}.`));
    }
    const [name, badName] = sourceNameFrom(options.name);
    if (badName) return Fail(badName);
    const [ref, badRef] = sourceRefFrom(kind === 'git' ? options.ref : undefined);
    if (badRef) return Fail(badRef);
    const source: SkillSource = {
      ...made,
      ...(name ? { name } : {}),
      ...(ref ? { ref } : {}),
      ...(kind === 'git' && options.syncAtStart ? { syncAtStart: true } : {}),
      ...(options.floorId ? { floors: [options.floorId] } : {}),
    };
    return this.kept(source);
  }

  /** Changes a source's name, pin, sync at start or floors; its registry's skills and types follow its floors. */
  async update(
    sourceId: string,
    changes: SourceChanges,
  ): Promise<Result<SkillSource, SkillSourceNotFoundFailure | InvalidSkillSourceFailure | Failure>> {
    const current = this.sources.get(sourceId);
    if (!current) return Fail(new SkillSourceNotFoundFailure(sourceId));
    const [name, badName] = changes.name === undefined ? Ok(current.name) : sourceNameFrom(changes.name ?? undefined);
    if (badName) return Fail(badName);
    const [ref, badRef] =
      changes.ref === undefined || current.kind !== 'git' ? Ok(current.ref) : sourceRefFrom(changes.ref ?? undefined);
    if (badRef) return Fail(badRef);
    const syncAtStart = current.kind === 'git' && (changes.syncAtStart ?? current.syncAtStart);
    const floors = changes.floors === undefined ? current.floors : (changes.floors ?? undefined);
    const { name: _name, ref: _ref, syncAtStart: _syncAtStart, floors: _floors, ...rest } = current;
    const source: SkillSource = {
      ...rest,
      ...(name ? { name } : {}),
      ...(ref ? { ref } : {}),
      ...(syncAtStart ? { syncAtStart: true } : {}),
      ...(floors ? { floors: [...new Set(floors)] } : {}),
    };
    if (changes.floors !== undefined) {
      this.library.refloor(sourceId, source.floors);
      const [, failure] = (await this.agentTypes?.refloor(sourceId, source.floors)) ?? Ok(undefined);
      if (failure) return Fail(failure);
    }
    return this.kept(source);
  }

  /** Removes a source, and the skills and types its registry brought; refused while someone works as one of them. */
  async remove(sourceId: string): Promise<Result<void, SkillSourceNotFoundFailure | Failure>> {
    if (!this.sources.has(sourceId)) return Fail(new SkillSourceNotFoundFailure(sourceId));
    const [, typesFailure] = (await this.agentTypes?.forget(sourceId)) ?? Ok(undefined);
    if (typesFailure) return Fail(typesFailure);
    this.library.forget(sourceId);
    const [, failure] = await this.repository.remove(sourceId);
    if (failure) return Fail(failure);
    this.sources.delete(sourceId);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /**
   * Syncs a git source: reads its repository at its pin and puts its skills and agent types in the library, read-only, on
   * the floors it is on. While it runs the source says so; then it says what it brought, or why it failed.
   */
  async sync(sourceId: string): Promise<Result<SourceSync, SkillSourceNotFoundFailure | InvalidSkillSourceFailure>> {
    const source = this.sources.get(sourceId);
    if (!source) return Fail(new SkillSourceNotFoundFailure(sourceId));
    if (source.kind !== 'git') return Fail(new InvalidSkillSourceFailure(`${source.url} is not a git repository.`));
    if (source.sync?.state === 'syncing') return Ok(source.sync);
    const { message: _message, ...before } = source.sync ?? {};
    this.sources.set(sourceId, { ...source, sync: { ...before, state: 'syncing', at: this.clock.now() } });
    this.events.publish({ type: 'office.changed' });
    const [snapshot, readFailure] = await this.reader.snapshot(source.url, source.ref);
    const now = this.sources.get(sourceId);
    if (!now) return Fail(new SkillSourceNotFoundFailure(sourceId));
    if (readFailure)
      return this.synced(now, { ...before, state: 'failed', at: this.clock.now(), message: readFailure.message });
    const skills = this.library.mirror(
      sourceId,
      snapshot.skills.map(({ text, files }) => ({ text, files })),
      now.floors,
    );
    const [types, typesFailure] = this.agentTypes
      ? await this.agentTypes.mirror(
          sourceId,
          snapshot.agentTypes.map((type) => type.text),
          now.floors,
        )
      : Ok({ kept: [], taken: [], unreadable: 0 });
    if (typesFailure) {
      return this.synced(now, { ...before, state: 'failed', at: this.clock.now(), message: SAVE_TYPES_FAILED });
    }
    const taken = [...skills.taken, ...types.taken];
    const unreadable = skills.unreadable + types.unreadable;
    return this.synced(now, {
      state: 'synced',
      at: this.clock.now(),
      route: snapshot.route,
      commit: snapshot.commit,
      skills: skills.kept.length,
      agentTypes: types.kept.length,
      ...(taken.length > 0 ? { taken } : {}),
      ...(unreadable > 0 ? { unreadable } : {}),
    });
  }

  /** Syncs every git source, oldest first, so the first by name wins the same way each time. */
  async syncAll(only: (source: SkillSource) => boolean = () => true): Promise<readonly SourceSync[]> {
    const done: SourceSync[] = [];
    for (const source of this.list().filter((one) => one.kind === 'git' && only(one))) {
      const [sync] = await this.sync(source.id);
      if (sync) done.push(sync);
    }
    return done;
  }

  /** Syncs the git sources set to sync each time the office starts. */
  syncAtStart(): Promise<readonly SourceSync[]> {
    return this.syncAll((source) => source.syncAtStart === true);
  }

  private async synced(
    source: SkillSource,
    sync: SourceSync,
  ): Promise<Result<SourceSync, SkillSourceNotFoundFailure | InvalidSkillSourceFailure>> {
    await this.kept({ ...source, sync });
    return Ok(sync);
  }

  private async kept(source: SkillSource): Promise<Result<SkillSource, StorageFailure>> {
    const [, failure] = await this.repository.save(source);
    if (failure) return Fail(failure);
    this.sources.set(source.id, source);
    this.events.publish({ type: 'office.changed' });
    return Ok(source);
  }

  /** What a source offers: the skills its registry page lists, or the ones its repository keeps. */
  async browse(sourceId: string): Promise<Browsed> {
    const source = this.sources.get(sourceId);
    if (!source) return Fail(new SkillSourceNotFoundFailure(sourceId));
    if (source.kind === 'git') {
      const [read, failure] = await this.repositoryRead(source.url);
      if (failure) return Fail(failure);
      const titles = this.agentTypes && read.types.length > 0 ? await this.agentTypes.titles() : [];
      return Ok([
        ...read.skills.map((skill) => ({
          name: skill.name,
          description: skill.description,
          origin: skill.folder,
          ref: skill.file.path,
          files: skill.file.files,
          installed: this.library.get(skill.name) !== undefined,
        })),
        ...(this.agentTypes ? read.types : []).map((type) => ({
          name: type.title,
          description: type.description,
          origin: type.folder,
          ref: type.file.path,
          files: 0,
          installed: titles.includes(type.title),
          kind: 'agentType' as const,
        })),
      ]);
    }
    const [html, failure] = await this.reader.page(source.url);
    if (failure) return Fail(failure);
    return Ok(
      registryEntries(html, source.url).map((entry) => ({
        name: entry.name,
        description: '',
        origin: entry.source,
        ref: `${entry.source}/${entry.name}`,
        files: 0,
        installed: this.library.get(entry.name) !== undefined,
      })),
    );
  }

  /**
   * Installs a source's skill into the library: `ref` is what `browse` gave. A registry's skill is read from the repository
   * its page links to.
   */
  async install(sourceId: string, ref: string): Promise<Installed> {
    const source = this.sources.get(sourceId);
    if (!source) return Fail(new SkillSourceNotFoundFailure(sourceId));
    if (source.kind === 'git' && this.agentTypes) {
      const [read, readFailure] = await this.repositoryRead(source.url);
      if (readFailure) return Fail(readFailure);
      const type = read.types.find((each) => each.file.path === ref);
      if (type) return this.agentTypes.save(type.file.text);
    }
    const [skill, failure] = await (source.kind === 'git'
      ? this.inRepository(source.url, ref)
      : this.inRegistry(source.url, ref));
    if (failure) return Fail(failure);
    const { skill: found, url } = skill;
    let files: readonly SkillFile[] = [];
    if (found.file.files > 0) {
      const [folder, folderFailure] = await this.reader.skillFolder(url, found.folder);
      if (folderFailure) return Fail(folderFailure);
      files = folder;
    }
    const [added, invalid] = this.library.add(found.file.text, undefined, files);
    return invalid ? Fail(invalid) : Ok({ id: added.id });
  }

  private async inRepository(url: string, path: string): Promise<Result<Found, SkillSourceFailure>> {
    const [skills, failure] = await this.repositorySkills(url);
    if (failure) return Fail(failure);
    const skill = skills.find((each) => each.file.path === path);
    return skill ? Ok({ skill, url }) : Fail(new SkillSourceFailure(`${url} has no skill at ${path}.`));
  }

  private async inRegistry(url: string, ref: string): Promise<Result<Found, SkillSourceFailure>> {
    const parts = ref.split('/');
    const [owner, repo, name] = parts;
    if (parts.length !== 3 || !owner || !repo || !name)
      return Fail(new SkillSourceFailure(`${ref} is not a registry skill.`));
    const page = new URL(`/${parts.map(encodeURIComponent).join('/')}`, url).href;
    const [html, pageFailure] = await this.reader.page(page);
    if (pageFailure) return Fail(pageFailure);
    const repository = repositoryLink(html, page, `${owner}/${repo}`);
    if (!repository) return Fail(new SkillSourceFailure(`${page} links to no repository for ${owner}/${repo}.`));
    const [skills, failure] = await this.repositorySkills(repository);
    if (failure) return Fail(failure);
    const skill = skillNamed(skills, name);
    return skill
      ? Ok({ skill, url: repository })
      : Fail(new SkillSourceFailure(`${repository} has no skill called ${name}.`));
  }

  private async repositorySkills(url: string): Promise<Result<readonly RepositorySkill[], SkillSourceFailure>> {
    const [read, failure] = await this.repositoryRead(url);
    return failure ? Fail(failure) : Ok(read.skills);
  }

  private async repositoryRead(url: string): Promise<Result<RepositoryRead, SkillSourceFailure>> {
    const now = Date.parse(this.clock.now());
    const known = this.read.get(url);
    if (known && now - known.at < REPOSITORY_FRESH_MS) return Ok(known);
    const [files, failure] = await this.reader.repository(url);
    if (failure) return Fail(failure);
    const read = { at: now, skills: repositorySkills(files), types: repositoryAgentTypes(files) };
    this.read.set(url, read);
    return Ok(read);
  }
}
