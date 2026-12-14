import i18n from './i18n';

describe('formatting', () => {
  afterAll(() => i18n.changeLanguage('en'));

  it.each([
    ['en', '12,345 of 200,000 tokens'],
    ['pt-PT', '12 345 de 200 000 tokens'],
  ])('writes numbers the %s way', async (language, expected) => {
    // Arrange
    await i18n.changeLanguage(language);

    // Act
    const text = i18n.t('drawer.usage', { used: 12345, size: 200000 });

    // Assert
    expect(text.replace(/\s/g, ' ')).toBe(expected);
  });

  it.each([
    ['en', 1, '1 queued message'],
    ['en', 3, '3 queued messages'],
    ['pt-PT', 1, '1 mensagem na fila'],
    ['pt-PT', 3, '3 mensagens na fila'],
  ])('counts queued messages in %s: %i', async (language, count, expected) => {
    // Arrange
    await i18n.changeLanguage(language);

    // Act
    const text = i18n.t('drawer.queued', { count });

    // Assert
    expect(text).toBe(expected);
  });
});
