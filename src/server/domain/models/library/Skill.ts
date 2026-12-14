import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { InvalidSkillFailure } from './failures/InvalidSkillFailure';

export const MAX_SKILL_TEXT = 100_000;
export const MAX_SKILL_DESCRIPTION = 1024;
const SKILL_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SKILL_ID = 64;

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
};

/** A file a skill's folder keeps beside its SKILL.md. */
export type SkillFile = {
  /** From the skill's folder, with forward slashes. */
  readonly path: string;
  readonly text: string;
};

export const MAX_SKILL_FILES = 50;
export const MAX_SKILL_FILE_TEXT = 100_000;
export const MAX_SKILL_FILES_TEXT = 400_000;

const SAFE_PATH = /^(?!.*(?:^|\/)\.\.?(?:\/|$))[\w.@+-]+(?:\/[\w.@+-]+)*$/;

/**
 * The files of a skill's folder it may keep: relative paths inside the folder, text only, each and all of them within
 * the limits. The SKILL.md itself is not one of them; a file that does not fit is left out, never the skill.
 */
export function skillFilesFrom(files: readonly SkillFile[]): readonly SkillFile[] {
  const kept: SkillFile[] = [];
  let total = 0;
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    const fits =
      SAFE_PATH.test(file.path) &&
      file.path !== 'SKILL.md' &&
      !file.text.includes('\0') &&
      file.text.length <= MAX_SKILL_FILE_TEXT &&
      total + file.text.length <= MAX_SKILL_FILES_TEXT &&
      kept.length < MAX_SKILL_FILES;
    if (!fits) continue;
    kept.push(file);
    total += file.text.length;
  }
  return kept;
}

export type SkillManifest = {
  readonly id: string;
  readonly description: string;
  readonly userInvocable: boolean;
  /** The instructions after the frontmatter. */
  readonly body: string;
};

const unquote = (value: string) => value.trim().replace(/^(["'])(.*)\1$/s, '$2');

/** The frontmatter's `key: value` lines, keys in lower case; an indented line continues the value before it. */
export function frontmatter(lines: readonly string[]): Map<string, string> {
  const fields = new Map<string, string>();
  let last: string | undefined;
  for (const line of lines) {
    const field = /^([A-Za-z][\w-]*):(.*)$/.exec(line);
    if (field) {
      last = field[1]!.toLowerCase();
      fields.set(last, field[2]!.trim());
    } else if (last && /^\s+\S/.test(line)) {
      fields.set(last, `${fields.get(last)} ${line.trim()}`.trim());
    }
  }
  return new Map([...fields].map(([key, value]) => [key, unquote(value.replace(/^[>|]-?\s*/, ''))]));
}

/** Reads a SKILL.md: its id (`name`), what it is for (`description`), who runs it and its instructions. */
export function parseSkill(text: string): Result<SkillManifest, InvalidSkillFailure> {
  const source = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (source.length > MAX_SKILL_TEXT) {
    return Fail(new InvalidSkillFailure(`A skill has at most ${MAX_SKILL_TEXT} characters.`));
  }
  const lines = source.split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end < 0) {
    return Fail(
      new InvalidSkillFailure(
        'A skill starts with frontmatter between two "---" lines, with its name and description.',
      ),
    );
  }
  const fields = frontmatter(lines.slice(1, end));
  const id = fields.get('name') ?? '';
  if (!SKILL_ID.test(id) || id.length > MAX_SKILL_ID) {
    return Fail(
      new InvalidSkillFailure(
        `A skill's name is its id: lower-case letters, digits and single hyphens, at most ${MAX_SKILL_ID} characters.`,
      ),
    );
  }
  const description = fields.get('description') ?? '';
  if (!description || description.length > MAX_SKILL_DESCRIPTION) {
    return Fail(
      new InvalidSkillFailure(
        `A skill needs a description of what it does and when to use it, at most ${MAX_SKILL_DESCRIPTION} characters.`,
      ),
    );
  }
  const body = lines
    .slice(end + 1)
    .join('\n')
    .trim();
  if (!body) return Fail(new InvalidSkillFailure('A skill needs instructions after its frontmatter.'));
  const userInvocable = /^(true|yes)$/i.test(fields.get('user-invocable') ?? '');
  return Ok({ id, description, userInvocable, body });
}

/** The skill a SKILL.md makes, new or replacing one; a built-in the user edits becomes theirs. */
export function skillFrom(
  text: string,
  now: string,
  existing?: Partial<Pick<Skill, 'createdAt' | 'floors' | 'files'>>,
): Result<Skill, InvalidSkillFailure> {
  const [manifest, failure] = parseSkill(text);
  if (failure) return Fail(failure);
  return Ok({
    id: manifest.id,
    description: manifest.description,
    userInvocable: manifest.userInvocable,
    text: text.replace(/\r\n/g, '\n').trim(),
    builtIn: false,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    ...(existing?.floors ? { floors: existing.floors } : {}),
    ...(existing?.files?.length ? { files: existing.files } : {}),
  });
}

/** The skills section of a person's instructions: what each of their skills is for, and how to read one. */
export function skillsSection(
  skills: readonly Pick<Skill, 'id' | 'description' | 'userInvocable'>[],
): string | undefined {
  if (skills.length === 0) return undefined;
  const lines = skills.map(
    (skill) =>
      `- ${skill.id}: ${skill.description}${skill.userInvocable ? ' (the user may also ask for it by name)' : ''}`,
  );
  return [
    '## Your skills',
    'Before work a skill covers, read it with the office tool `skills_read` and follow it.',
    ...lines,
  ].join('\n');
}
