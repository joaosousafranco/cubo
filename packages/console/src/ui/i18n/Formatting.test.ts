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

  it.each([
    ['en', 'elevator.needsYou', 1, '1 needs you'],
    ['en', 'elevator.needsYou', 2, '2 need you'],
    ['en', 'floor.counts.needsYou', 1, '1 needs you'],
    ['en', 'floor.counts.needsYou', 2, '2 need you'],
    ['en', 'elevator.working', 1, '1 working'],
    ['en', 'elevator.queued', 2, '2 queued'],
    ['en', 'floor.counts.idle', 1, '1 without work'],
    ['pt-PT', 'elevator.needsYou', 1, '1 precisa de si'],
    ['pt-PT', 'elevator.needsYou', 2, '2 precisam de si'],
    ['pt-PT', 'floor.counts.needsYou', 1, '1 precisa de si'],
    ['pt-PT', 'floor.counts.needsYou', 2, '2 precisam de si'],
    ['pt-PT', 'elevator.working', 2, '2 a trabalhar'],
    ['pt-PT', 'elevator.queued', 1, '1 na fila'],
    ['pt-PT', 'floor.counts.idle', 2, '2 sem trabalho'],
  ] as const)(
    'agrees a count with its state in %s: %s, %i',
    async (language, key, count, expected) => {
      // Arrange
      await i18n.changeLanguage(language);

      // Act
      const text = i18n.t(key, { count });

      // Assert
      expect(text).toBe(expected);
    },
  );
});
