import { TrayLanguage } from './TrayLanguage';

describe('TrayLanguage', () => {
  it.each(['pt-PT', 'pt-BR', 'pt', 'PT-pt'])('speaks Portuguese to a %s system', (locale) => {
    // Act
    const labels = new TrayLanguage().labelsFor(locale);

    // Assert
    expect([labels.open, labels.quit]).toEqual(['Abrir o Cubo', 'Sair']);
  });

  it.each(['en-GB', 'en', 'fr-FR', '', 'ptx'])('speaks English to a %s system', (locale) => {
    // Act
    const labels = new TrayLanguage().labelsFor(locale);

    // Assert
    expect([labels.open, labels.quit]).toEqual(['Open Cubo', 'Quit']);
  });

  it('has every text in both languages', () => {
    // Act
    const [english, portuguese] = [
      new TrayLanguage().labelsFor('en'),
      new TrayLanguage().labelsFor('pt'),
    ];

    // Assert
    expect(Object.keys(portuguese)).toEqual(Object.keys(english));
    expect([english.endedSilently('1'), portuguese.endedSilently('1')]).toEqual([
      'The office ended without a message (exit code 1).',
      'O escritório terminou sem mensagem (código de saída 1).',
    ]);
  });
});
