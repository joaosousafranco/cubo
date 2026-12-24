import type { LibraryProposal } from '@cubo/contract/kernel/LibraryProposals';

export const MAX_SKILL_TEXT = 100_000;
export const MAX_SKILL_DESCRIPTION = 1024;
/**
 * A skill in the office library: a `SKILL.md`, its frontmatter (`name`, `description`, `user-invocable`) and its
 * instructions. Agent types name the skills their people use. One the user may run with /id is `userInvocable`; the
 * others are used when they apply.
 */
export type Skill = {
  readonly id: string;
  readonly description: string;
  readonly userInvocable: boolean;
  /** The whole SKILL.md, as written. */
  readonly text: string;
  readonly builtIn: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** The floors whose library has it; left out, every floor has it (the built-ins and older skills). */
  readonly floors?: readonly string[];
  /** The other text files of its folder (scripts, references, templates), by their path in the folder. */
  readonly files?: readonly SkillFile[];
  /** The registry it comes from: read-only in the office, changed only by a sync. */
  readonly registry?: string;
  /** A task wrote it: only that task and its sub-tasks read it, and it is in no list, until you keep it. */
  readonly proposal?: LibraryProposal;
};

/** A skill a task proposed. */
export type ProposedSkill = Skill & { readonly proposal: LibraryProposal };

/** A file a skill's folder keeps beside its SKILL.md. */
export type SkillFile = {
  /** From the skill's folder, with forward slashes. */
  readonly path: string;
  readonly text: string;
};

export const MAX_SKILL_FILES = 50;
export const MAX_SKILL_FILE_TEXT = 100_000;
export const MAX_SKILL_FILES_TEXT = 400_000;
export type SkillManifest = {
  readonly id: string;
  readonly description: string;
  readonly userInvocable: boolean;
  /** The instructions after the frontmatter. */
  readonly body: string;
};
