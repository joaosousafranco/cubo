import { Injectable } from '@nestjs/common';
import type { Skill } from './Skill';

/** The most skills a suggestion gives a type. */
export const MAX_SUGGESTED_SKILLS = 10;

/** What an agent type is, as far as choosing its skills goes. */
export type AdvisedType = {
  readonly title: string;
  readonly description?: string;
  readonly instructions?: string;
};

/** Asks the office which skills fit a task, and reads its answer. */
@Injectable()
export class SkillAdvice {
  /** The question that asks a small model which of the library's skills fit an agent type. */
  skillAdviceInstruction(
    type: AdvisedType,
    skills: readonly Pick<Skill, 'id' | 'description'>[],
  ): string {
    const about = [
      type.title.trim() ? `Title: ${type.title.trim()}` : '',
      type.description?.trim() ? `Description: ${type.description.trim()}` : '',
      type.instructions?.trim() ? `Instructions:\n${type.instructions.trim().slice(0, 4000)}` : '',
    ].filter(Boolean);
    return [
      'An office library has these skills:',
      ...skills.map((skill) => `- ${skill.id}: ${skill.description}`),
      '',
      'Which of them fit the people of this agent type, for the work it does?',
      ...about,
      '',
      `Reply with the ids of the skills that fit, one per line, at most ${MAX_SUGGESTED_SKILLS}, and nothing else. Reply "none" when none fits.`,
    ].join('\n');
  }

  /** The library's skills a reply names, each once, in the reply's order. */
  parseSkillAdvice(answer: string, skills: readonly Pick<Skill, 'id'>[]): readonly string[] {
    const known = new Set(skills.map((skill) => skill.id));
    const named = answer
      .split(/[\n,]/)
      .map((line) =>
        line
          .replace(/^[\s\-*•\d.)]+/, '')
          .replace(/[`'"]/g, '')
          .trim()
          .replace(/[\s:].*$/s, ''),
      )
      .filter((id) => known.has(id));
    return [...new Set(named)].slice(0, MAX_SUGGESTED_SKILLS);
  }
}
