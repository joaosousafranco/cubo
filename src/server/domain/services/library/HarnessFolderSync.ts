import { Fail, type Result } from '@jsfsi-core/ts-crossplatform';

import type { AgentType } from '../../models/agent-type/AgentType';
import { agentTypeToMarkdown } from '../../models/agent-type/FolderAgentType';
import { FileExistsFailure } from '../../models/files/failures/FileExistsFailure';
import type { Floor } from '../../models/floor/Floor';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import { harnessHome } from '../../models/harness/BuiltInHarnesses';
import type { Harness } from '../../models/harness/Harness';
import { skillOnFloor, typeOnFloor } from '../../models/library/FloorLibrary';
import { type MaterializedSet, materializedId } from '../../models/library/MaterializedSet';
import type { Skill } from '../../models/library/Skill';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { Repository } from '../../ports/Repository';
import type { FileChangeFailure, FileFailure, WorkspaceFiles } from '../../ports/WorkspaceFiles';

type Skills = { list(): readonly Skill[] };

export type SyncFailure = FloorNotFoundFailure | StorageFailure | FileFailure | FileChangeFailure;

/**
 * Writes a floor's library into the folder its harness reads (Claude Code's `.claude`, the cross-harness `.agents`), so
 * the skills and agents show up there as the harness's own. It keeps a record of what it wrote, so a later sync
 * overwrites and removes only its own files and never one the user put there. It is best-effort: a task runs whether or
 * not the write lands.
 */
export class HarnessFolderSync {
  constructor(
    private readonly floors: Repository<Floor>,
    private readonly agentTypes: Repository<AgentType>,
    private readonly skills: Skills,
    private readonly files: WorkspaceFiles,
    private readonly manifest: Repository<MaterializedSet>,
  ) {}

  async sync(floorId: string, harness: Pick<Harness, 'id'>): Promise<Result<void, SyncFailure>> {
    const [floor, floorFailure] = await this.floors.get(floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const [types, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    const home = harnessHome(harness);
    const desired = new Map<string, string>();
    for (const skill of this.skills.list().filter((one) => skillOnFloor(one, floor))) {
      desired.set(`${home}/skills/${skill.id}/SKILL.md`, skill.text.endsWith('\n') ? skill.text : `${skill.text}\n`);
      for (const file of skill.files ?? []) {
        desired.set(`${home}/skills/${skill.id}/${file.path}`, file.text);
      }
    }
    for (const type of types.filter(
      (one) => !one.temporary && one.harnessId === harness.id && typeOnFloor(one, floor),
    )) {
      desired.set(`${home}/agents/${type.id}.md`, agentTypeToMarkdown(type));
    }
    return this.reconcile(floor, materializedId(floorId, home), desired);
  }

  private async reconcile(
    floor: Floor,
    id: string,
    desired: ReadonlyMap<string, string>,
  ): Promise<Result<void, SyncFailure>> {
    const [record, recordFailure] = await this.manifest.get(id);
    if (recordFailure) return Fail(recordFailure);
    for (const [path, text] of desired) {
      const [, failure] = await this.put(floor.path, path, text);
      if (failure) return Fail(failure);
    }
    for (const path of (record?.paths ?? []).filter((one) => !desired.has(one))) {
      await this.files.remove(floor.path, path);
    }
    return this.manifest.save({ id, paths: [...desired.keys()] });
  }

  /** Writes a file, making the folders above it first; a folder or file already there is left to be written over. */
  private async put(root: string, path: string, text: string): Promise<Result<void, FileFailure | FileChangeFailure>> {
    const segments = path.split('/');
    let dir = '';
    for (const segment of segments.slice(0, -1)) {
      dir = dir ? `${dir}/${segment}` : segment;
      const [, failure] = await this.files.create(root, dir, 'folder');
      if (failure && !(failure instanceof FileExistsFailure)) return Fail(failure);
    }
    const [, createFailure] = await this.files.create(root, path, 'file');
    if (createFailure && !(createFailure instanceof FileExistsFailure)) return Fail(createFailure);
    return this.files.write(root, path, text);
  }
}
