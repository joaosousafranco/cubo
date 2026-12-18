import { BUILT_IN_SKILLS } from './BuiltInSkills';
import { WORK_SKILLS } from './WorkSkills';

describe('WORK_SKILLS', () => {
  it('are built-ins, written in the office’s own words, naming no product', () => {
    // Act
    const named = WORK_SKILLS.filter((skill) =>
      /\b(anthropic|claude|openai|gemini|codex|cursor|github|gitlab|jira|slack|vercel|wcag)\b/i.test(
        skill.text,
      ),
    ).map((skill) => skill.id);
    const builtIn = WORK_SKILLS.every((skill) => BUILT_IN_SKILLS.includes(skill));

    // Assert
    expect({ named, builtIn, many: WORK_SKILLS.length >= 20 }).toEqual({
      named: [],
      builtIn: true,
      many: true,
    });
  });
});
