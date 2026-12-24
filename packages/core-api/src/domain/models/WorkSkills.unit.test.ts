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

  it('has the security review leave costly security choices to the user', () => {
    // Arrange
    const text = WORK_SKILLS.find((skill) => skill.id === 'security-review')?.text ?? '';

    // Act
    const section = text.includes('## Trade-offs: the user decides');

    // Assert
    expect({ section, risk: text.includes('accepting the risk included') }).toEqual({
      section: true,
      risk: true,
    });
  });

  it('teaches the leads to write new agent types and skills with the office tools, scripts for fixed steps, and no secrets', () => {
    // Arrange
    const skill = WORK_SKILLS.find((one) => one.id === 'build-your-team');

    // Assert
    expect(skill?.types).toEqual(['unit-director', 'product-owner', 'tech-lead']);
    for (const phrase of [
      'agent_types_propose',
      'skills_propose',
      '.cubo/proposals/skills/<id>/SKILL.md',
      'a script in the same folder',
      'Never put a secret',
    ]) {
      expect(skill?.text).toContain(phrase);
    }
  });
});
