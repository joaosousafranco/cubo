import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { SkillSourceFailure } from '../models/library/failures/SkillSourceFailure';
import type { RepositorySkillFile } from '../models/library/RepositorySkills';
import type { SkillFile } from '../models/library/Skill';
import type { RegistrySnapshot } from '../models/library/SkillSource';

/** Reads what skill sources offer: a registry's web pages and a git repository's SKILL.md files. */
export type SkillSourceReader = {
  /** A web page's HTML. */
  page(url: string): Promise<Result<string, SkillSourceFailure>>;
  /** Every SKILL.md and AGENT.md of the repository at `url`, at its default branch. */
  repository(url: string): Promise<Result<readonly RepositorySkillFile[], SkillSourceFailure>>;
  /** The other files of a skill's folder in the repository at `url`, by their path in that folder. */
  skillFolder(url: string, folder: string): Promise<Result<readonly SkillFile[], SkillSourceFailure>>;
  /**
   * Every skill and agent type of the repository at `url`, at the commit, tag or branch `ref` (else its default branch):
   * reached over https, else over ssh when its host takes ssh connections.
   */
  snapshot(url: string, ref?: string): Promise<Result<RegistrySnapshot, SkillSourceFailure>>;
};
