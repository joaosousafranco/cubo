import type { SourceRoute, SourceSync } from '@cubo/contract/kernel/SourceSync';

import type { SkillFile } from './Skill';

export type { SourceRoute, SourceSync };

/** A registry site lists skills on its pages; a git repository keeps them as `SKILL.md` files. */
export type SkillSourceKind = 'registry' | 'git';

/**
 * Where the library finds skills: a registry site's page, or a git repository. A git repository is also a registry the
 * office syncs: its skills and agent types come into the library read-only, on the floors it is on.
 */
export type SkillSource = {
  readonly id: string;
  readonly kind: SkillSourceKind;
  readonly url: string;
  readonly addedAt: string;
  /** What the user calls it; left out, its address. */
  readonly name?: string;
  /** The commit, tag or branch it is pinned to; left out, its default branch. */
  readonly ref?: string;
  /** Synced each time the office starts. */
  readonly syncAtStart?: boolean;
  /** The floors it is on; left out, every floor. */
  readonly floors?: readonly string[];
  readonly sync?: SourceSync;
};

/** What a sync reads of a repository at its pin: every skill (with its folder's other files) and agent type it keeps. */
export type RegistrySnapshot = {
  readonly route: SourceRoute;
  readonly commit: string;
  readonly skills: readonly {
    readonly path: string;
    readonly text: string;
    readonly files: readonly SkillFile[];
  }[];
  readonly agentTypes: readonly { readonly path: string; readonly text: string }[];
};
/** A skill a source offers, and whether the library has a skill of that name. */
export type SourceSkill = {
  /** Its name, the id it gets in the library. */
  readonly name: string;
  /** What it does, when the source says. */
  readonly description: string;
  /** Where it is in the source: the registry's `owner/repo`, or the folder of its SKILL.md in the repository. */
  readonly origin: string;
  /** What `install` takes to find it again. */
  readonly ref: string;
  /** The other files of its folder, which the library leaves out: it keeps the SKILL.md only. */
  readonly files: number;
  readonly installed: boolean;
  /** An agent type a repository keeps, installed as an agent type instead of a skill; left out for a skill. */
  readonly kind?: 'agentType';
};
