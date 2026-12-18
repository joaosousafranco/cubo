import { TestModels } from '../../../test/TestModels';
import { MAX_NAME_LENGTH } from './Naming';

const models = new TestModels();

describe('Naming', () => {
  describe('namingInstruction', () => {
    it('asks for a short name in the task’s language and gives the task', () => {
      // Act
      const instruction = models.naming.namingInstruction(' Implement a snake game ');

      // Assert
      expect({
        opens: instruction.startsWith('Name this task in 2 to 5 words'),
        ends: instruction.endsWith('Do not do the task.\n\nThe task:\nImplement a snake game'),
      }).toEqual({ opens: true, ends: true });
    });
  });

  describe('shortName', () => {
    it.each([
      ['Snake game', 'Snake game'],
      ['\n\n**Snake game**\nextra', 'Snake game'],
      ['# Name: "Snake game."', 'Snake game'],
      ['`Jogo da cobra`', 'Jogo da cobra'],
      ['“Refund rounding fix”', 'Refund rounding fix'],
      ['', ''],
    ])('reads %j as %j', (answer, name) => {
      expect(models.naming.shortName(answer)).toBe(name);
    });

    it('cuts a long name at a word', () => {
      // Act
      const name = models.naming.shortName(
        'Implement the whole snake game with levels, scores and a leaderboard',
      );

      // Assert
      expect({ name, short: name.length <= MAX_NAME_LENGTH }).toEqual({
        name: 'Implement the whole snake game with levels…',
        short: true,
      });
    });

    it('cuts a long name without spaces anywhere', () => {
      // Act
      const name = models.naming.shortName('x'.repeat(60));

      // Assert
      expect(name).toBe(`${'x'.repeat(MAX_NAME_LENGTH - 1)}…`);
    });
  });
});
