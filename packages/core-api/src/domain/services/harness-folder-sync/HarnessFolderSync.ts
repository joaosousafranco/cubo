import { createHash } from 'node:crypto';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { MaterializedSetsRepository } from '../../../repositories/materialized-sets-repository/MaterializedSetsRepository';
import type { AgentType } from '../../models/AgentType';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypeRules } from '../../models/AgentTypeRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { BuiltInHarnesses } from '../../models/BuiltInHarnesses';
import { FileExistsFailure } from '../../models/FileExistsFailure';
import { FileNotFoundFailure } from '../../models/FileNotFoundFailure';
import type { Floor } from '../../models/Floor';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLibrary } from '../../models/FloorLibrary';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderAgentTypeFormat } from '../../models/FolderAgentTypeFormat';
import type { Harness } from '../../models/Harness';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { MaterializedIds } from '../../models/MaterializedIds';
import type { MaterializedSet } from '../../models/MaterializedSet';
import type { Skill } from '../../models/Skill';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type FileChangeFailure,
  type FileFailure,
  WorkspaceFiles,
} from '../../ports/WorkspaceFiles';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';

export type SyncFailure = FloorNotFoundFailure | StorageFailure | FileFailure | FileChangeFailure;

type Hashes = Readonly<Record<string, string>>;

/** What a cleanup did with the paths it was given. */
type Pruned = {
  /** Paths still the office's: removing them failed, so a later cleanup tries again. */
  readonly left: readonly string[];
  readonly removed: number;
  /** Files kept because the user changed them: they are the user's now, and forgotten. */
  readonly kept: number;
};

/** What became of one path: already gone, removed, kept as the user's, or still there after a failure. */
type Outcome = 'gone' | 'removed' | 'changed' | 'failed';

/** What a write did: wrote the file, left one the user put there first, or left one the user changed since. */
type Put = 'written' | 'theirs' | 'changed';

/**
 * Writes a floor's library into the folder its harness reads (Claude Code's `.claude`, the cross-harness `.agents`), so
 * the skills and agents show up there as the harness's own, but only on a floor that asked for it
 * (`libraryInProject`): agents in the office get the library through the office tools, so by default the project stays
 * as the user left it, and a sync removes what the office wrote there before. It keeps a record of what it wrote, with
 * each file's content hash, so a sync overwrites and removes only its own files: a file the user put there first stays
 * as it is, and so does one the user changed since. A cleanup removes plain files and links by themselves, never a
 * folder's contents, then the folders it left empty; it tells the user once per floor what it removed and kept. It is
 * best-effort: a task runs whether or not the write lands.
 */
@Injectable()
export class HarnessFolderSync {
  constructor(
    private readonly floors: FloorsRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly skills: SkillLibrary,
    private readonly files: WorkspaceFiles,
    private readonly manifest: MaterializedSetsRepository,
    private readonly settings: SettingsService,
    private readonly builtInHarnesses: BuiltInHarnesses,
    private readonly floorLibrary: FloorLibrary,
    private readonly agentTypeRules: AgentTypeRules,
    private readonly folderAgentTypeFormat: FolderAgentTypeFormat,
    private readonly materializedIds: MaterializedIds,
    private readonly events: OfficeEvents,
  ) {}

  async sync(floorId: string, harness: Pick<Harness, 'id'>): Promise<Result<void, SyncFailure>> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    if (!floor.libraryInProject) return this.clear(floor);
    const [types, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    const home = this.builtInHarnesses.harnessHome(harness);
    const office = this.settings.current().officeHarnessId;
    const desired = this.libraryFiles(
      home,
      this.skills.list().filter((one) => this.floorLibrary.skillOnFloor(one, floor)),
      types.filter(
        (one) =>
          !one.temporary &&
          !one.hidden &&
          !one.proposal &&
          this.agentTypeRules.harnessIdOf(one, office) === harness.id &&
          this.floorLibrary.typeOnFloor(one, floor),
      ),
    );
    return this.reconcile(floor, this.materializedIds.materializedId(floorId, home), home, desired);
  }

  /**
   * Removes the files the office wrote into a floor's folder, across the harness homes, and forgets them: a file the user
   * put there was never the office's, and one the user changed is theirs now, so both stay. A path whose removal failed
   * stays in the record for the next cleanup.
   */
  async clear(floor: Pick<Floor, 'id' | 'path' | 'name'>): Promise<Result<void, StorageFailure>> {
    const [records, failure] = await this.manifest.list();
    if (failure) return Fail(failure);
    const prefix = this.materializedIds.materializedId(floor.id, '');
    let removed = 0;
    let kept = 0;
    for (const record of records.filter(
      (one) => one.id.startsWith(prefix) && one.paths.length > 0,
    )) {
      const home = record.id.slice(prefix.length);
      const pruned = await this.prune(floor.path, home, record.paths, record.hashes);
      removed += pruned.removed;
      kept += pruned.kept;
      const [, saveFailure] = await this.manifest.save(
        this.record(record.id, pruned.left, record.hashes),
      );
      if (saveFailure) return Fail(saveFailure);
    }
    this.tell(floor, removed, kept);
    return Ok(undefined);
  }

  private async reconcile(
    floor: Floor,
    id: string,
    home: string,
    desired: ReadonlyMap<string, string>,
  ): Promise<Result<void, SyncFailure>> {
    const [record, recordFailure] = await this.manifest.get(id);
    if (recordFailure) return Fail(recordFailure);
    const ours = new Set(record?.paths ?? []);
    const written = new Map<string, string>();
    let changed = 0;
    for (const [path, text] of desired) {
      // A record from before hashes has only what the office would write now to compare with.
      const expected = ours.has(path) ? (record?.hashes?.[path] ?? this.hashOf(text)) : undefined;
      const [put, failure] = await this.put(floor.path, path, text, expected);
      if (failure) return Fail(failure);
      if (put === 'written') written.set(path, this.hashOf(text));
      if (put === 'changed') changed += 1;
    }
    const stale = [...ours].filter((one) => !desired.has(one));
    const pruned = await this.prune(floor.path, home, stale, record?.hashes);
    this.tell(floor, pruned.removed, pruned.kept + changed);
    return this.manifest.save(
      this.record(id, [...written.keys(), ...pruned.left], {
        ...record?.hashes,
        ...Object.fromEntries(written),
      }),
    );
  }

  /** The files a library makes in a harness home, by path: each skill's folder and each agent type's file. */
  private libraryFiles(
    home: string,
    skills: readonly Skill[],
    types: readonly AgentType[],
  ): Map<string, string> {
    const files = new Map<string, string>();
    for (const skill of skills) {
      files.set(
        `${home}/skills/${skill.id}/SKILL.md`,
        skill.text.endsWith('\n') ? skill.text : `${skill.text}\n`,
      );
      for (const file of skill.files ?? []) {
        files.set(`${home}/skills/${skill.id}/${file.path}`, file.text);
      }
    }
    for (const type of types) {
      files.set(
        `${home}/agents/${type.id}.md`,
        this.folderAgentTypeFormat.agentTypeToMarkdown(type),
      );
    }
    return files;
  }

  /**
   * Removes the office's files among `paths`: each whose content still matches what the office wrote (its hash, or for
   * an older record what the office would write now; a file it cannot render stays). A link goes by itself, a folder
   * stays, and so do the folders above that still hold something.
   */
  private async prune(
    root: string,
    home: string,
    paths: readonly string[],
    hashes: Hashes | undefined,
  ): Promise<Pruned> {
    let rendered: ReadonlyMap<string, string> | undefined;
    const expected = async (path: string): Promise<string | undefined> => {
      const hash = hashes?.[path];
      if (hash !== undefined) return hash;
      rendered ??= await this.rendered(home);
      const text = rendered.get(path);
      return text === undefined ? undefined : this.hashOf(text);
    };
    const left: string[] = [];
    let removed = 0;
    let kept = 0;
    for (const path of paths) {
      const outcome = await this.removeOwn(root, home, path, expected);
      if (outcome === 'failed') left.push(path);
      if (outcome === 'removed') removed += 1;
      if (outcome === 'changed') kept += 1;
    }
    return { left, removed, kept };
  }

  /** What the office would write now for every skill and agent type into a home; nothing when the types cannot be read. */
  private async rendered(home: string): Promise<ReadonlyMap<string, string>> {
    const [types] = await this.agentTypes.list();
    return types
      ? this.libraryFiles(
          home,
          this.skills.list(),
          types.filter((one) => !one.proposal),
        )
      : new Map();
  }

  private async removeOwn(
    root: string,
    home: string,
    path: string,
    expected: (path: string) => Promise<string | undefined>,
  ): Promise<Outcome> {
    const [kind, kindFailure] = await this.files.entryKind(root, path);
    if (kindFailure) return this.outcomeOf(kindFailure);
    if (kind === 'other') return 'changed';
    if (kind === 'file') {
      const [content, readFailure] = await this.files.read(root, path);
      if (readFailure) return this.outcomeOf(readFailure);
      const hash = await expected(path);
      if (content.kind !== 'text' || hash === undefined || this.hashOf(content.text) !== hash)
        return 'changed';
    }
    const [, unlinkFailure] = await this.files.unlink(root, path);
    if (unlinkFailure) return this.outcomeOf(unlinkFailure);
    await this.removeEmptyFolders(root, home, path);
    return 'removed';
  }

  /** A path that is not there any more is gone; any other failure leaves it the office's, to try again. */
  private outcomeOf(failure: FileFailure): Outcome {
    return failure instanceof FileNotFoundFailure ? 'gone' : 'failed';
  }

  /**
   * The folders above a removed file, nearest first, while each is left empty; never the harness folder itself, which may
   * have been there before the office.
   */
  private async removeEmptyFolders(root: string, home: string, path: string): Promise<void> {
    const segments = path.split('/');
    const top = home.split('/').length;
    for (let depth = segments.length - 1; depth > top; depth -= 1) {
      const [gone] = await this.files.removeEmptyFolder(root, segments.slice(0, depth).join('/'));
      if (!gone) return;
    }
  }

  /** A record of the paths, with the hashes of those it has; none at all when there are none. */
  private record(
    id: string,
    paths: readonly string[],
    hashes: Hashes | undefined,
  ): MaterializedSet {
    const kept = Object.fromEntries(
      paths.flatMap((path) => {
        const hash = hashes?.[path];
        return hash === undefined ? [] : [[path, hash]];
      }),
    );
    return Object.keys(kept).length > 0 ? { id, paths, hashes: kept } : { id, paths };
  }

  /** One notice for the floor, when the cleanup removed or kept anything. */
  private tell(floor: Pick<Floor, 'id' | 'name'>, removed: number, kept: number): void {
    if (removed + kept === 0) return;
    this.events.publish({
      type: 'notice',
      notice: { kind: 'libraryCleaned', floorId: floor.id, floorName: floor.name, removed, kept },
    });
  }

  private hashOf(text: string): string {
    return createHash('sha256').update(text, 'utf8').digest('hex');
  }

  /**
   * Writes a file, making the folders above it first, and answers what it did. A file already there is written over only
   * when the office wrote it before (`expected` holds the hash of what it wrote) and it still is as the office wrote it;
   * one the user put there, or changed since, is left as it is.
   */
  private async put(
    root: string,
    path: string,
    text: string,
    expected: string | undefined,
  ): Promise<Result<Put, FileFailure | FileChangeFailure>> {
    const segments = path.split('/');
    let dir = '';
    for (const segment of segments.slice(0, -1)) {
      dir = dir ? `${dir}/${segment}` : segment;
      const [, failure] = await this.files.create(root, dir, 'folder');
      if (failure && !(failure instanceof FileExistsFailure)) return Fail(failure);
    }
    const [, createFailure] = await this.files.create(root, path, 'file');
    if (createFailure && !(createFailure instanceof FileExistsFailure)) return Fail(createFailure);
    if (createFailure) {
      if (expected === undefined) return Ok('theirs');
      const [content, readFailure] = await this.files.read(root, path);
      if (readFailure) return Fail(readFailure);
      if (content.kind !== 'text' || this.hashOf(content.text) !== expected) return Ok('changed');
    }
    const [, writeFailure] = await this.files.write(root, path, text);
    return writeFailure ? Fail(writeFailure) : Ok('written');
  }
}
