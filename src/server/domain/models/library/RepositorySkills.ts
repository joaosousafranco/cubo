import { parseAgentManifest } from '../agent-type/AgentManifest';
import { parseSkill } from './Skill';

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

/** The folder a path is in, from the repository's top. */
export const folderOf = (path: string) => path.split('/').slice(0, -1).join('/');

/** The valid skills of a repository, by name; of two with one name, the one nearer the top. */
export function repositorySkills(files: readonly RepositorySkillFile[]): readonly RepositorySkill[] {
  const found = new Map<string, RepositorySkill>();
  const nearestFirst = [...files].sort((a, b) => a.path.split('/').length - b.path.split('/').length);
  for (const file of nearestFirst) {
    if (isAgentFile(file.path)) continue;
    const [manifest] = parseSkill(file.text);
    if (!manifest || found.has(manifest.id)) continue;
    found.set(manifest.id, { name: manifest.id, description: manifest.description, folder: folderOf(file.path), file });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The skill a registry names `name`: its folder is called so, or its manifest is. */
export function skillNamed(skills: readonly RepositorySkill[], name: string): RepositorySkill | undefined {
  const lowered = name.toLowerCase();
  return (
    skills.find((skill) => skill.folder.split('/').at(-1)?.toLowerCase() === lowered) ??
    skills.find((skill) => skill.name === lowered)
  );
}

/** The file name an agent type has in a repository. */
export const AGENT_FILE = 'AGENT.md';

const isAgentFile = (path: string) => path === AGENT_FILE || path.endsWith(`/${AGENT_FILE}`);

/** A repository's agent type: its title and description, and its AGENT.md. */
export type RepositoryAgentType = {
  readonly title: string;
  readonly description: string;
  readonly folder: string;
  readonly file: RepositorySkillFile;
};

/** The valid agent types of a repository's AGENT.md files, by title. */
export function repositoryAgentTypes(files: readonly RepositorySkillFile[]): readonly RepositoryAgentType[] {
  return files
    .filter((file) => isAgentFile(file.path))
    .flatMap((file) => {
      const [type] = parseAgentManifest(file.text);
      return type?.title
        ? [{ title: type.title, description: type.description!, folder: folderOf(file.path), file }]
        : [];
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}
