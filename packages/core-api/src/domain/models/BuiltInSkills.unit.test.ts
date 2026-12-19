import { TestModels } from '../../../test/TestModels';
import { BUILT_IN_AGENT_TYPES } from './BuiltInAgentTypes';
import { BUILT_IN_SKILLS } from './BuiltInSkills';

const models = new TestModels();

describe('BUILT_IN_SKILLS', () => {
  it('are each a valid skill named for its id, given only to built-in types', () => {
    // Arrange
    const types = new Set(BUILT_IN_AGENT_TYPES.map((type) => type.id));

    // Act
    const read = BUILT_IN_SKILLS.map((skill) => {
      const [manifest, failure] = models.skillFiles.parseSkill(skill.text);
      return {
        named: manifest?.id === skill.id,
        failure,
        typesKnown: skill.types.every((type) => types.has(type)),
      };
    });

    // Assert
    expect(read).toEqual(
      BUILT_IN_SKILLS.map(() => ({ named: true, failure: undefined, typesKnown: true })),
    );
  });

  it('cover every built-in type that is not hidden', () => {
    // Act
    const given = new Set(BUILT_IN_SKILLS.flatMap((skill) => skill.types));

    // Assert
    expect([...given].sort()).toEqual(
      BUILT_IN_AGENT_TYPES.filter((type) => !type.hidden)
        .map((type) => type.id)
        .sort(),
    );
  });

  it('give each built-in type the skills that name it', () => {
    // Act
    const missing = BUILT_IN_AGENT_TYPES.flatMap((type) =>
      BUILT_IN_SKILLS.filter(
        (skill) => skill.types.includes(type.id) && !type.skills?.includes(skill.id),
      ).map((skill) => `${type.id}:${skill.id}`),
    );

    // Assert
    expect(missing).toEqual([]);
  });

  it('have ids of their own', () => {
    // Act
    const ids = BUILT_IN_SKILLS.map((skill) => skill.id);

    // Assert
    expect(new Set(ids).size).toBe(ids.length);
  });
});
