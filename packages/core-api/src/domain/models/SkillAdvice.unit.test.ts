import { TestModels } from '../../../test/TestModels';
import { MAX_SUGGESTED_SKILLS } from './SkillAdvice';

const models = new TestModels();

const SKILLS = [
  { id: 'review-a-change', description: 'Reviews a change' },
  { id: 'test-first-change', description: 'Changes code test first' },
];

describe('SkillAdvice', () => {
  describe('skillAdviceInstruction', () => {
    it('lists the library and says what the type is, leaving out what it does not say', () => {
      // Act
      const full = models.skillAdvice.skillAdviceInstruction(
        { title: 'QA', description: ' Tests ', instructions: ' Break things. ' },
        SKILLS,
      );
      const bare = models.skillAdvice.skillAdviceInstruction(
        { title: 'QA', description: ' ', instructions: '' },
        SKILLS,
      );

      // Assert
      expect({
        full: full.split('\n').slice(0, 8),
        bare: bare.includes('Description') || bare.includes('Instructions'),
      }).toEqual({
        full: [
          'An office library has these skills:',
          '- review-a-change: Reviews a change',
          '- test-first-change: Changes code test first',
          '',
          'Which of them fit the people of this agent type, for the work it does?',
          'Title: QA',
          'Description: Tests',
          'Instructions:',
        ],
        bare: false,
      });
    });

    it('leaves out the title of a type that has none yet', () => {
      // Act
      const untitled = models.skillAdvice.skillAdviceInstruction(
        { title: ' ', instructions: 'Review changes.' },
        SKILLS,
      );

      // Assert
      expect({
        title: untitled.includes('Title:'),
        instructions: untitled.includes('Instructions:\nReview changes.'),
      }).toEqual({
        title: false,
        instructions: true,
      });
    });
  });

  describe('parseSkillAdvice', () => {
    it('takes the library skills a reply names, each once, however they are listed', () => {
      // Act
      const read = models.skillAdvice.parseSkillAdvice(
        '- `test-first-change`\n1. review-a-change: fits\nmade-up\ntest-first-change, none',
        SKILLS,
      );

      // Assert
      expect(read).toEqual(['test-first-change', 'review-a-change']);
    });

    it('gives at most the most a suggestion may, and nothing for "none"', () => {
      // Arrange
      const many = Array.from({ length: MAX_SUGGESTED_SKILLS + 3 }, (_, index) => ({
        id: `s${index}`,
      }));

      // Act
      const capped = models.skillAdvice.parseSkillAdvice(
        many.map((skill) => skill.id).join('\n'),
        many,
      );

      // Assert
      expect({
        capped: capped.length,
        none: models.skillAdvice.parseSkillAdvice('none', SKILLS),
      }).toEqual({
        capped: MAX_SUGGESTED_SKILLS,
        none: [],
      });
    });
  });
});
