import { TestModels } from '../../../test/TestModels';

const models = new TestModels();
describe('OracleText', () => {
  it('trims the given characters from both ends only', () => {
    expect(models.oracleText.trimChars('**`a*b`**', '*`')).toBe('a*b');
  });

  it('trims everything when the text is only those characters', () => {
    expect(models.oracleText.trimChars('***', '*')).toBe('');
  });

  it('clips long text', () => {
    expect([models.oracleText.clip('  short  '), models.oracleText.clip('abcdef', 3)]).toEqual([
      'short',
      'abc…',
    ]);
  });

  it('names a type in kebab case', () => {
    expect([
      models.oracleText.typeName({ title: ' Code reviewer ' }),
      models.oracleText.typeName({ title: 'Técnico de QA!' }),
    ]).toEqual(['code-reviewer', 'técnico-de-qa']);
  });

  it('finds a type by name, title or id, ignoring case', () => {
    // Arrange
    const types = [
      { id: 'r', title: 'Code reviewer' },
      { id: 'dev-1', title: 'Software Engineer' },
    ];

    // Act
    const found = ['CODE-REVIEWER', 'code reviewer', 'DEV-1', 'tester', undefined].map(
      (text) => models.oracleText.findTypeNamed(types, text)?.id,
    );

    // Assert
    expect(found).toEqual(['r', 'r', 'dev-1', undefined, undefined]);
  });
});
