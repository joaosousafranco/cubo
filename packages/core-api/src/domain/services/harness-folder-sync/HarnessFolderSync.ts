import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { MaterializedSetsRepository } from '../../../repositories/materialized-sets-repository/MaterializedSetsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypeRules } from '../../models/AgentTypeRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { BuiltInHarnesses } from '../../models/BuiltInHarnesses';
import { FileExistsFailure } from '../../models/FileExistsFailure';
import type { Floor } from '../../models/Floor';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLibrary } from '../../models/FloorLibrary';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderAgentTypeFormat } from '../../models/FolderAgentTypeFormat';
import type { Harness } from '../../models/Harness';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { MaterializedIds } from '../../models/MaterializedIds';
import type { StorageFailure } from '../../models/StorageFailure';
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

/**
 * Writes a floor's library into the folder its harness reads (Claude Code's `.claude`, the cross-harness `.agents`), so
 * the skills and agents show up there as the harness's own, but only on a floor that asked for it
 * (`libraryInProject`): agents in the office get the library through the office tools, so by default the project stays
 * as the user left it, and a sync removes what the office wrote there before. It keeps a record of what it wrote, so a sync overwrites and
 * removes only its own files: a file the user put there first stays as it is, and the office leaves that one out. It
 * is best-effort: a task runs whether or not the write lands.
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
    const desired = new Map<string, string>();
    for (const skill of this.skills
      .list()
      .filter((one) => this.floorLibrary.skillOnFloor(one, floor))) {
      desired.set(
        `${home}/skills/${skill.id}/SKILL.md`,
        skill.text.endsWith('\n') ? skill.text : `${skill.text}\n`,
      );
      for (const file of skill.files ?? []) {
        desired.set(`${home}/skills/${skill.id}/${file.path}`, file.text);
      }
    }
    for (const type of types.filter(
      (one) =>
        !one.temporary &&
        !one.hidden &&
        this.agentTypeRules.harnessIdOf(one, office) === harness.id &&
        this.floorLibrary.typeOnFloor(one, floor),
    )) {
      desired.set(
        `${home}/agents/${type.id}.md`,
        this.folderAgentTypeFormat.agentTypeToMarkdown(type),
      );
    }
    return this.reconcile(floor, this.materializedIds.materializedId(floorId, home), desired);
  }

  /**
   * Removes the files the office wrote into a floor's folder, across the harness homes, and forgets them: a file the user
   * put there was never the office's, so it stays.
   */
  async clear(floor: Pick<Floor, 'id' | 'path'>): Promise<Result<void, StorageFailure>> {
    const [records, failure] = await this.manifest.list();
    if (failure) return Fail(failure);
    const prefix = this.materializedIds.materializedId(floor.id, '');
    for (const record of records.filter(
      (one) => one.id.startsWith(prefix) && one.paths.length > 0,
    )) {
      for (const path of record.paths) await this.files.remove(floor.path, path);
      const [, saveFailure] = await this.manifest.save({ id: record.id, paths: [] });
      if (saveFailure) return Fail(saveFailure);
    }
    return Ok(undefined);
  }

  private async reconcile(
    floor: Floor,
    id: string,
    desired: ReadonlyMap<string, string>,
  ): Promise<Result<void, SyncFailure>> {
    const [record, recordFailure] = await this.manifest.get(id);
    if (recordFailure) return Fail(recordFailure);
    const ours = new Set(record?.paths ?? []);
    const written: string[] = [];
    for (const [path, text] of desired) {
      const [wrote, failure] = await this.put(floor.path, path, text, ours.has(path));
      if (failure) return Fail(failure);
      if (wrote) written.push(path);
    }
    for (const path of [...ours].filter((one) => !desired.has(one))) {
      await this.files.remove(floor.path, path);
    }
    return this.manifest.save({ id, paths: written });
  }

  /**
   * Writes a file, making the folders above it first, and answers whether it did. A file already there is written over
   * only when the office wrote it before (`ours`); one the user put there is left as it is.
   */
  private async put(
    root: string,
    path: string,
    text: string,
    ours: boolean,
  ): Promise<Result<boolean, FileFailure | FileChangeFailure>> {
    const segments = path.split('/');
    let dir = '';
    for (const segment of segments.slice(0, -1)) {
      dir = dir ? `${dir}/${segment}` : segment;
      const [, failure] = await this.files.create(root, dir, 'folder');
      if (failure && !(failure instanceof FileExistsFailure)) return Fail(failure);
    }
    const [, createFailure] = await this.files.create(root, path, 'file');
    if (createFailure instanceof FileExistsFailure && !ours) return Ok(false);
    if (createFailure && !(createFailure instanceof FileExistsFailure)) return Fail(createFailure);
    const [, writeFailure] = await this.files.write(root, path, text);
    return writeFailure ? Fail(writeFailure) : Ok(true);
  }
}
