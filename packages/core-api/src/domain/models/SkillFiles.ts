import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidSkillFailure } from './InvalidSkillFailure';
import {
  MAX_SKILL_DESCRIPTION,
  MAX_SKILL_FILE_TEXT,
  MAX_SKILL_FILES,
  MAX_SKILL_FILES_TEXT,
  MAX_SKILL_TEXT,
  type Skill,
  type SkillFile,
  type SkillManifest,
} from './Skill';

const SKILL_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const MAX_SKILL_ID = 64;

const SAFE_PATH = /^(?!.*(?:^|\/)\.\.?(?:\/|$))[\w.@+-]+(?:\/[\w.@+-]+)*$/;

/** Reads a skill's SKILL.md and files, and writes the skills section a prompt carries. */
@Injectable()
export class SkillFiles {
  /**
   * The files of a skill's folder it may keep: relative paths inside the folder, text only, each and all of them within
   * the limits. The SKILL.md itself is not one of them; a file that does not fit is left out, never the skill.
   */
  skillFilesFrom(files: readonly SkillFile[]): readonly SkillFile[] {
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

  private unquote(value: string) {
    return value.trim().replace(/^(["'])(.*)\1$/s, '$2');
  }

  /** The frontmatter's `key: value` lines, keys in lower case; an indented line continues the value before it. */
  frontmatter(lines: readonly string[]): Map<string, string> {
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
    return new Map(
      [...fields].map(([key, value]) => [key, this.unquote(value.replace(/^[>|]-?\s*/, ''))]),
    );
  }

  /** A text file as it reads: without the byte order mark Windows editors write first, and with \n line endings. */
  fileText(text: string): string {
    return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  }

  /** Reads a SKILL.md: its id (`name`), what it is for (`description`), who runs it and its instructions. */
  parseSkill(text: string): Result<SkillManifest, InvalidSkillFailure> {
    const source = this.fileText(text);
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
    const fields = this.frontmatter(lines.slice(1, end));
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
    if (!body)
      return Fail(new InvalidSkillFailure('A skill needs instructions after its frontmatter.'));
    const userInvocable = /^(true|yes)$/i.test(fields.get('user-invocable') ?? '');
    return Ok({ id, description, userInvocable, body });
  }

  /** The skill a SKILL.md makes, new or replacing one; a built-in the user edits becomes theirs. */
  skillFrom(
    text: string,
    now: string,
    existing?: Partial<Pick<Skill, 'createdAt' | 'floors' | 'files'>>,
  ): Result<Skill, InvalidSkillFailure> {
    const [manifest, failure] = this.parseSkill(text);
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
  skillsSection(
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
}
