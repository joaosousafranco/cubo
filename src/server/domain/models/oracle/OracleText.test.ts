import { clip, findTypeNamed, trimChars, typeName } from './OracleText';

describe('OracleText', () => {
  it('trims the given characters from both ends only', () => {
    expect(trimChars('**`a*b`**', '*`')).toBe('a*b');
  });

  it('trims everything when the text is only those characters', () => {
    expect(trimChars('***', '*')).toBe('');
  });

  it('clips long text', () => {
    expect([clip('  short  '), clip('abcdef', 3)]).toEqual(['short', 'abc…']);
  });

  it('names a type in kebab case', () => {
    expect([typeName({ title: ' Code reviewer ' }), typeName({ title: 'Técnico de QA!' })]).toEqual([
      'code-reviewer',
      'técnico-de-qa',
    ]);
  });

  it('finds a type by name, title or id, ignoring case', () => {
    // Arrange
    const types = [
      { id: 'r', title: 'Code reviewer' },
      { id: 'dev-1', title: 'Software Engineer' },
    ];

    // Act
    const found = ['CODE-REVIEWER', 'code reviewer', 'DEV-1', 'tester', undefined].map(
      (text) => findTypeNamed(types, text)?.id,
    );

    // Assert
    expect(found).toEqual(['r', 'r', 'dev-1', undefined, undefined]);
  });
});
