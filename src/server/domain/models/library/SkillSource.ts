import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { SourceRoute, SourceSync } from '#shared/kernel/SourceSync';
import { InvalidSkillSourceFailure } from './failures/InvalidSkillSourceFailure';

import type { SkillFile } from './Skill';

export type { SourceRoute, SourceSync };

/** A registry site lists skills on its pages; a git repository keeps them as `SKILL.md` files. */
export const SKILL_SOURCE_KINDS = ['registry', 'git'] as const;
export type SkillSourceKind = (typeof SKILL_SOURCE_KINDS)[number];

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
  readonly skills: readonly { readonly path: string; readonly text: string; readonly files: readonly SkillFile[] }[];
  readonly agentTypes: readonly { readonly path: string; readonly text: string }[];
};

const REF = /^[A-Za-z0-9_][\w./-]{0,199}$/;
const MAX_NAME = 80;

/** A pin as the user wrote it, checked: a commit, a tag or a branch name, never an option for git. */
export function sourceRefFrom(raw: string | undefined): Result<string | undefined, InvalidSkillSourceFailure> {
  const ref = raw?.trim();
  if (!ref) return Ok(undefined);
  return REF.test(ref) && !ref.includes('..')
    ? Ok(ref)
    : Fail(new InvalidSkillSourceFailure(`${ref} is not a commit, a tag or a branch.`));
}

/** A source's name as the user wrote it: trimmed, at most 80 characters; empty leaves it out. */
export function sourceNameFrom(raw: string | undefined): Result<string | undefined, InvalidSkillSourceFailure> {
  const name = raw?.trim();
  if (!name) return Ok(undefined);
  return name.length <= MAX_NAME
    ? Ok(name)
    : Fail(new InvalidSkillSourceFailure(`A source's name has at most ${MAX_NAME} characters.`));
}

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

/** A source from what the user gave: a web address, read over http or https. */
export function skillSourceFrom(input: {
  readonly id: string;
  readonly kind: SkillSourceKind;
  readonly url: string;
  readonly now: string;
}): Result<SkillSource, InvalidSkillSourceFailure> {
  const url = input.url.trim();
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    return Fail(new InvalidSkillSourceFailure('A skill source is a web address starting with https://.'));
  }
  return Ok({ id: input.id, kind: input.kind, url, addedAt: input.now });
}
