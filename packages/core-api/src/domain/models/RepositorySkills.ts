import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentManifest } from './AgentManifest';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from './SkillFiles';

/** A SKILL.md a repository keeps, and how many other files its folder has. */
export type RepositorySkillFile = {
  /** From the repository's top. */
  readonly path: string;
  readonly text: string;
  readonly files: number;
};

/** A repository's skill: its manifest and where it is. */
export type RepositorySkill = {
  readonly name: string;
  readonly description: string;
  /** The folder of its SKILL.md; empty for one at the top. */
  readonly folder: string;
  readonly file: RepositorySkillFile;
};
/** The file name an agent type has in a repository. */
export const AGENT_FILE = 'AGENT.md';
/** A repository's agent type: its title and description, and its AGENT.md. */
export type RepositoryAgentType = {
  readonly title: string;
  readonly description: string;
  readonly folder: string;
  readonly file: RepositorySkillFile;
};

/** Finds the skills and agent types a git repository keeps. */
@Injectable()
export class RepositorySkills {
  constructor(
    private readonly agentManifest: AgentManifest,
    private readonly skillFiles: SkillFiles,
  ) {}

  /** The folder a path is in, from the repository's top. */
  folderOf(path: string) {
    return path.split('/').slice(0, -1).join('/');
  }

  /** The valid skills of a repository, by name; of two with one name, the one nearer the top. */
  repositorySkills(files: readonly RepositorySkillFile[]): readonly RepositorySkill[] {
    const found = new Map<string, RepositorySkill>();
    const nearestFirst = [...files].sort(
      (a, b) => a.path.split('/').length - b.path.split('/').length,
    );
    for (const file of nearestFirst) {
      if (this.isAgentFile(file.path)) continue;
      const [manifest] = this.skillFiles.parseSkill(file.text);
      if (!manifest || found.has(manifest.id)) continue;
      found.set(manifest.id, {
        name: manifest.id,
        description: manifest.description,
        folder: this.folderOf(file.path),
        file,
      });
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The skill a registry names `name`: its folder is called so, or its manifest is. */
  skillNamed(skills: readonly RepositorySkill[], name: string): RepositorySkill | undefined {
    const lowered = name.toLowerCase();
    return (
      skills.find((skill) => skill.folder.split('/').at(-1)?.toLowerCase() === lowered) ??
      skills.find((skill) => skill.name === lowered)
    );
  }

  private isAgentFile(path: string) {
    return path === AGENT_FILE || path.endsWith(`/${AGENT_FILE}`);
  }

  /** The valid agent types of a repository's AGENT.md files, by title. */
  repositoryAgentTypes(files: readonly RepositorySkillFile[]): readonly RepositoryAgentType[] {
    return files
      .filter((file) => this.isAgentFile(file.path))
      .flatMap((file) => {
        const [type] = this.agentManifest.parseAgentManifest(file.text);
        return type?.title
          ? [
              {
                title: type.title,
                description: type.description!,
                folder: this.folderOf(file.path),
                file,
              },
            ]
          : [];
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  }
}
