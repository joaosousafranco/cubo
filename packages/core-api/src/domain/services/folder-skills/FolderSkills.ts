import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { MaterializedSetsRepository } from '../../../repositories/materialized-sets-repository/MaterializedSetsRepository';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import type { FolderAgentType } from '../../models/FolderAgentType';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderAgentTypeFormat } from '../../models/FolderAgentTypeFormat';
import type { Skill } from '../../models/Skill';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from '../../models/SkillFiles';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkspaceFiles } from '../../ports/WorkspaceFiles';

/** Where a repository keeps skills of its own: Claude Code's, the cross-harness one and the office's (the old folder too). */
export const FOLDER_SKILL_DIRS = [
  '.claude/skills',
  '.agents/skills',
  '.cubo/skills',
  '.xp-office/skills',
] as const;

/** Where a repository keeps agents of its own for its harnesses (the old folder too). */
export const FOLDER_AGENT_DIRS = [
  '.claude/agents',
  '.agents/agents',
  '.cubo/agents',
  '.xp-office/agents',
] as const;

/** A skill a floor's folder brings with it: read-only in the office, kept in the repository. */
export type FolderSkill = Pick<Skill, 'id' | 'description' | 'userInvocable' | 'text'> & {
  /** Its SKILL.md, from the folder's top. */
  readonly path: string;
};

/** The skills in a floor's folder (`<dir>/<id>/SKILL.md`), listed after the library's own. Harnesses read them there too. */
@Injectable()
export class FolderSkills {
  constructor(
    private readonly floors: FloorsRepository,
    private readonly files: WorkspaceFiles,
    /** What the office itself wrote into the folder: left out of the listing, since the library already has it. */
    private readonly manifest: MaterializedSetsRepository,
    private readonly folderAgentTypeFormat: FolderAgentTypeFormat,
    private readonly skillFiles: SkillFiles,
  ) {}

  async list(
    floorId: string,
  ): Promise<Result<readonly FolderSkill[], FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const managed = await this.managed(floorId);
    const found = new Map<string, FolderSkill>();
    for (const dir of FOLDER_SKILL_DIRS) {
      const [listing] = await this.files.list(floor.path, dir);
      for (const entry of listing?.entries.filter((one) => one.kind === 'folder') ?? []) {
        const path = `${entry.path}/SKILL.md`;
        if (managed.has(path)) continue;
        const skill = await this.read(floor.path, path);
        if (skill && !found.has(skill.id)) found.set(skill.id, skill);
      }
    }
    return Ok([...found.values()].sort((a, b) => a.id.localeCompare(b.id)));
  }

  /** The agents a floor's folder defines (`<dir>/<name>.md`), listed read-only after the library's types; the first by name wins. */
  async agentTypes(
    floorId: string,
  ): Promise<Result<readonly FolderAgentType[], FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const managed = await this.managed(floorId);
    const found = new Map<string, FolderAgentType>();
    for (const dir of FOLDER_AGENT_DIRS) {
      const [listing] = await this.files.list(floor.path, dir);
      for (const entry of listing?.entries.filter(
        (one) => one.kind === 'file' && one.path.endsWith('.md'),
      ) ?? []) {
        if (managed.has(entry.path)) continue;
        const [content] = await this.files.read(floor.path, entry.path);
        const agent =
          content?.kind === 'text'
            ? this.folderAgentTypeFormat.folderAgentTypeFrom(content.text, entry.path)
            : undefined;
        if (agent && !found.has(agent.id)) found.set(agent.id, agent);
      }
    }
    return Ok([...found.values()].sort((a, b) => a.id.localeCompare(b.id)));
  }

  /** The paths the office wrote into this floor's folder, across the harness homes, so the listing can leave them out. */
  private async managed(floorId: string): Promise<ReadonlySet<string>> {
    const [records] = await this.manifest.list();
    const prefix = `${floorId}:`;
    return new Set(
      (records ?? []).filter((one) => one.id.startsWith(prefix)).flatMap((one) => one.paths),
    );
  }

  private async read(root: string, path: string): Promise<FolderSkill | undefined> {
    const [content] = await this.files.read(root, path);
    if (content?.kind !== 'text') return undefined;
    const [manifest] = this.skillFiles.parseSkill(content.text);
    if (!manifest) return undefined;
    const { id, description, userInvocable } = manifest;
    return {
      id,
      description,
      userInvocable,
      text: content.text.replace(/\r\n/g, '\n').trim(),
      path,
    };
  }
}
