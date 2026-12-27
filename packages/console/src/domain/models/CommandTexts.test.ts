import { CommandTexts, LONG_SPACE_RUN } from './CommandTexts';

const texts = new CommandTexts();

describe('CommandTexts', () => {
  describe('happy path', () => {
    it('keeps an ordinary command whole, its lines, tabs, indents and one empty line included', () => {
      // Arrange
      const command = 'gh pr list \\\n\t--json title |\n\n    jq ".[].title"';

      // Act
      const parts = texts.parts(command);

      // Assert
      expect(parts).toEqual([{ kind: 'text', text: command }]);
    });
  });

  describe('edge cases', () => {
    it.each([
      ['a right-to-left override', '\u202e', 'U+202E'],
      ['a zero-width space', '\u200b', 'U+200B'],
      ['a no-break space, which no shell splits on', '\u00a0', 'U+00A0'],
      ['a carriage return', '\r', 'U+000D'],
      ['a blank braille sign', '\u2800', 'U+2800'],
      ['an invisible tag character', '\u{e0041}', 'U+E0041'],
      ['a private-use character', '\ue000', 'U+E000'],
    ])('names %s where it stands', (_what, hidden, code) => {
      // Act
      const parts = texts.parts(`rm ${hidden}x`);

      // Assert
      expect(parts).toEqual([
        { kind: 'text', text: 'rm ' },
        { kind: 'char', code },
        { kind: 'text', text: 'x' },
      ]);
    });

    it('names characters that stand together, at the start and the end, with no empty text between', () => {
      // Act
      const parts = texts.parts('\u200b\u200b');

      // Assert
      expect(parts).toEqual([
        { kind: 'char', code: 'U+200B' },
        { kind: 'char', code: 'U+200B' },
      ]);
    });

    it('says how many empty lines a run of them has', () => {
      // Act
      const parts = texts.parts('ls\n\n \t\n\nrm x');

      // Assert
      expect(parts).toEqual([
        { kind: 'text', text: 'ls\n' },
        { kind: 'blankLines', count: 3 },
        { kind: 'text', text: '\nrm x' },
      ]);
    });

    it('says how many spaces a long run of them has, and keeps a shorter one', () => {
      // Act
      const parts = texts.parts(
        `ls${' '.repeat(LONG_SPACE_RUN)};${' '.repeat(LONG_SPACE_RUN - 1)}x`,
      );

      // Assert
      expect(parts).toEqual([
        { kind: 'text', text: 'ls' },
        { kind: 'spaces', count: LONG_SPACE_RUN },
        { kind: 'text', text: `;${' '.repeat(LONG_SPACE_RUN - 1)}x` },
      ]);
    });
  });
});
