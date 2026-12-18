import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillSourcesRepository } from '../../../repositories/skill-sources-repository/SkillSourcesRepository';
import type { InvalidSkillFailure } from '../../models/InvalidSkillFailure';
import { InvalidSkillSourceFailure } from '../../models/InvalidSkillSourceFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RegistryPage } from '../../models/RegistryPage';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type RepositoryAgentType,
  type RepositorySkill,
  RepositorySkills,
} from '../../models/RepositorySkills';
import type { SkillFile } from '../../models/Skill';
import type {
  SkillSource,
  SkillSourceKind,
  SourceSkill,
  SourceSync,
} from '../../models/SkillSource';
import { SkillSourceFailure } from '../../models/SkillSourceFailure';
import { SkillSourceNotFoundFailure } from '../../models/SkillSourceNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillSourceRefs } from '../../models/SkillSourceRefs';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillSourceReader } from '../../ports/SkillSourceReader';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesService } from '../agent-types-service/AgentTypesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';

type Found = { readonly skill: RepositorySkill; readonly url: string };
type RepositoryRead = {
  readonly skills: readonly RepositorySkill[];
  readonly types: readonly RepositoryAgentType[];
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
@Injectable()
export class SkillSources {
  private readonly sources = new Map<string, SkillSource>();
  private readonly read = new Map<string, RepositoryRead & { readonly at: number }>();

  constructor(
    private readonly repository: SkillSourcesRepository,
    private readonly reader: SkillSourceReader,
    private readonly library: SkillLibrary,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly agentTypes: AgentTypesRepository,
    private readonly agentTypesService: AgentTypesService,
    private readonly skillSourceRefs: SkillSourceRefs,
    private readonly registryPage: RegistryPage,
    private readonly repositoryContents: RepositorySkills,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [sources, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const source of sources) {
      const stopped = source.sync?.state === 'syncing';
      this.sources.set(
        source.id,
        stopped
          ? { ...source, sync: { ...source.sync!, state: 'failed', message: STOPPED } }
          : source,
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
    const [made, invalid] = this.skillSourceRefs.skillSourceFrom({
      id: this.ids.newId('src'),
      kind,
      url,
      now: this.clock.now(),
    });
    if (invalid) return Fail(invalid);
    if (this.list().some((each) => each.url === made.url)) {
      return Fail(new InvalidSkillSourceFailure(`The library already has the source ${made.url}.`));
    }
    const [name, badName] = this.skillSourceRefs.sourceNameFrom(options.name);
    if (badName) return Fail(badName);
    const [ref, badRef] = this.skillSourceRefs.sourceRefFrom(
      kind === 'git' ? options.ref : undefined,
    );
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
  ): Promise<
    Result<SkillSource, SkillSourceNotFoundFailure | InvalidSkillSourceFailure | Failure>
  > {
    const current = this.sources.get(sourceId);
    if (!current) return Fail(new SkillSourceNotFoundFailure(sourceId));
    const [name, badName] =
      changes.name === undefined
        ? Ok(current.name)
        : this.skillSourceRefs.sourceNameFrom(changes.name ?? undefined);
    if (badName) return Fail(badName);
    const [ref, badRef] =
      changes.ref === undefined || current.kind !== 'git'
        ? Ok(current.ref)
        : this.skillSourceRefs.sourceRefFrom(changes.ref ?? undefined);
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
      const [, failure] = await this.agentTypesService.refloor(sourceId, source.floors);
      if (failure) return Fail(failure);
    }
    return this.kept(source);
  }

  /** Removes a source, and the skills and types its registry brought; refused while someone works as one of them. */
  async remove(sourceId: string): Promise<Result<void, SkillSourceNotFoundFailure | Failure>> {
    if (!this.sources.has(sourceId)) return Fail(new SkillSourceNotFoundFailure(sourceId));
    const [, typesFailure] = await this.agentTypesService.forget(sourceId);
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
  async sync(
    sourceId: string,
  ): Promise<Result<SourceSync, SkillSourceNotFoundFailure | InvalidSkillSourceFailure>> {
    const source = this.sources.get(sourceId);
    if (!source) return Fail(new SkillSourceNotFoundFailure(sourceId));
    if (source.kind !== 'git')
      return Fail(new InvalidSkillSourceFailure(`${source.url} is not a git repository.`));
    if (source.sync?.state === 'syncing') return Ok(source.sync);
    const { message: _message, ...before } = source.sync ?? {};
    this.sources.set(sourceId, {
      ...source,
      sync: { ...before, state: 'syncing', at: this.clock.now() },
    });
    this.events.publish({ type: 'office.changed' });
    const [snapshot, readFailure] = await this.reader.snapshot(source.url, source.ref);
    const now = this.sources.get(sourceId);
    if (!now) return Fail(new SkillSourceNotFoundFailure(sourceId));
    if (readFailure)
      return this.synced(now, {
        ...before,
        state: 'failed',
        at: this.clock.now(),
        message: readFailure.message,
      });
    const skills = this.library.mirror(
      sourceId,
      snapshot.skills.map(({ text, files }) => ({ text, files })),
      now.floors,
    );
    const [types, typesFailure] = await this.agentTypesService.mirror(
      sourceId,
      snapshot.agentTypes.map((type) => type.text),
      now.floors,
    );
    if (typesFailure) {
      return this.synced(now, {
        ...before,
        state: 'failed',
        at: this.clock.now(),
        message: SAVE_TYPES_FAILED,
      });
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
  async syncAll(
    only: (source: SkillSource) => boolean = () => true,
  ): Promise<readonly SourceSync[]> {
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
      const titles = read.types.length > 0 ? await this.titles() : [];
      return Ok([
        ...read.skills.map((skill) => ({
          name: skill.name,
          description: skill.description,
          origin: skill.folder,
          ref: skill.file.path,
          files: skill.file.files,
          installed: this.library.get(skill.name) !== undefined,
        })),
        ...read.types.map((type) => ({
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
      this.registryPage.registryEntries(html, source.url).map((entry) => ({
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
    if (source.kind === 'registry') {
      const [found, failure] = await this.inRegistry(source.url, ref);
      return failure ? Fail(failure) : this.added(found);
    }
    const [read, readFailure] = await this.repositoryRead(source.url);
    if (readFailure) return Fail(readFailure);
    const type = read.types.find((each) => each.file.path === ref);
    if (type) return this.savedType(type.file.text);
    const found = read.skills.find((each) => each.file.path === ref);
    if (!found) return Fail(new SkillSourceFailure(`${source.url} has no skill at ${ref}.`));
    return this.added({ skill: found, url: source.url });
  }

  /** Puts a skill a source keeps in the library, with the files of its folder. */
  private async added({ skill, url }: Found): Promise<Installed> {
    let files: readonly SkillFile[] = [];
    if (skill.file.files > 0) {
      const [folder, folderFailure] = await this.reader.skillFolder(url, skill.folder);
      if (folderFailure) return Fail(folderFailure);
      files = folder;
    }
    const [added, invalid] = this.library.add(skill.file.text, undefined, files);
    return invalid ? Fail(invalid) : Ok({ id: added.id });
  }

  /** Saves an AGENT.md a source keeps as a new agent type. */
  private async savedType(text: string): Promise<Installed> {
    const [type, failure] = await this.agentTypesService.saveManifest(text);
    return failure ? Fail(failure) : Ok({ id: type.id });
  }

  /** The titles of the office's agent types, to say which of a source's types it has. */
  private async titles(): Promise<readonly string[]> {
    const [types] = await this.agentTypes.list();
    return types?.map((type) => type.title) ?? [];
  }

  private async inRegistry(url: string, ref: string): Promise<Result<Found, SkillSourceFailure>> {
    const parts = ref.split('/');
    const [owner, repo, name] = parts;
    if (parts.length !== 3 || !owner || !repo || !name)
      return Fail(new SkillSourceFailure(`${ref} is not a registry skill.`));
    const page = new URL(`/${parts.map(encodeURIComponent).join('/')}`, url).href;
    const [html, pageFailure] = await this.reader.page(page);
    if (pageFailure) return Fail(pageFailure);
    const repository = this.registryPage.repositoryLink(html, page, `${owner}/${repo}`);
    if (!repository)
      return Fail(new SkillSourceFailure(`${page} links to no repository for ${owner}/${repo}.`));
    const [skills, failure] = await this.repositorySkills(repository);
    if (failure) return Fail(failure);
    const skill = this.repositoryContents.skillNamed(skills, name);
    return skill
      ? Ok({ skill, url: repository })
      : Fail(new SkillSourceFailure(`${repository} has no skill called ${name}.`));
  }

  private async repositorySkills(
    url: string,
  ): Promise<Result<readonly RepositorySkill[], SkillSourceFailure>> {
    const [read, failure] = await this.repositoryRead(url);
    return failure ? Fail(failure) : Ok(read.skills);
  }

  private async repositoryRead(url: string): Promise<Result<RepositoryRead, SkillSourceFailure>> {
    const now = Date.parse(this.clock.now());
    const known = this.read.get(url);
    if (known && now - known.at < REPOSITORY_FRESH_MS) return Ok(known);
    const [files, failure] = await this.reader.repository(url);
    if (failure) return Fail(failure);
    const read = {
      at: now,
      skills: this.repositoryContents.repositorySkills(files),
      types: this.repositoryContents.repositoryAgentTypes(files),
    };
    this.read.set(url, read);
    return Ok(read);
  }
}
