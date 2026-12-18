import { TestModels } from '../../../test/TestModels';
import { BUILT_IN_AGENT_TYPES } from './BuiltInAgentTypes';
import { DOCUMENTATION_SKILLS } from './DocumentationSkills';

const models = new TestModels();

describe('DOCUMENTATION_SKILLS', () => {
  it('are each a valid skill named for its id and given to built-in types', () => {
    // Arrange
    const types = new Set(BUILT_IN_AGENT_TYPES.map((type) => type.id));

    // Act
    const read = DOCUMENTATION_SKILLS.map((skill) => {
      const [manifest, failure] = models.skillFiles.parseSkill(skill.text);
      return {
        named: manifest?.id === skill.id,
        failure,
        typesKnown: skill.types.length > 0 && skill.types.every((type) => types.has(type)),
      };
    });

    // Assert
    expect(read).toEqual(
      DOCUMENTATION_SKILLS.map(() => ({ named: true, failure: undefined, typesKnown: true })),
    );
  });

  it('all name the documentation-producer', () => {
    // Act
    const forProducer = DOCUMENTATION_SKILLS.filter((skill) =>
      skill.types.includes('documentation-producer'),
    );

    // Assert
    expect(forProducer.map((skill) => skill.id)).toEqual([
      'choose-a-documentation-format',
      'script-and-produce-feature-videos',
      'write-and-structure-shipped-docs',
      'build-an-onboarding-tutorial',
    ]);
  });

  it('tell the format skill to ask the user without adding an "other" option', () => {
    // Act
    const choose = DOCUMENTATION_SKILLS.find(
      (skill) => skill.id === 'choose-a-documentation-format',
    );

    // Assert
    expect({
      asks: choose?.text.includes('End your turn with one clear question'),
      noOther: choose?.text.includes('never add an "other" option'),
    }).toEqual({ asks: true, noOther: true });
  });
});
