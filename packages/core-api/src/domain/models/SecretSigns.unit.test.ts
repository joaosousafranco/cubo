import { SecretSigns } from './SecretSigns';

const signs = new SecretSigns();

describe('SecretSigns', () => {
  describe('happy path', () => {
    it.each([
      ['a flag on its own', ['agent', '--acp']],
      ['a flag and its value that are not secret', ['agent', '--mode fast']],
      ['a Windows switch that is not secret', ['agent.exe', '/mode:fast', '/verbose', 'on']],
      ['a Windows path', ['C:\\Program Files\\agent\\agent.exe', '--root', 'C:\\Users\\me']],
      ['a secret flag followed by another flag', ['agent', '--api-key', '--verbose']],
      ['a URL whose fragment names nothing secret', ['agent', 'https://h/docs#section=2']],
    ])('finds no secret in %s', (_case, words) => {
      // Act
      const found = signs.wordsCarrySecret(words);

      // Assert
      expect(found).toBe(false);
    });

    it('finds no secret in a URL without a user, a password or a secret parameter', () => {
      // Act
      const found = signs.urlCarriesSecret('https://h/openapi.json?page=2#top');

      // Assert
      expect(found).toBe(false);
    });
  });

  describe('error handling', () => {
    it.each([
      ['a flag and its value on one line', ['agent', '--api-key sk-live-abc']],
      ['a flag and its value as two words', ['agent', '--api-key', 'sk-live-abc']],
      ['an assigned flag', ['agent', '--token=abc']],
      ['a Windows switch with its value after a colon', ['agent.exe', '/apikey:sk-live-abc']],
      ['a Windows switch and its value on one line', ['agent.exe', '/apikey sk-live-abc']],
      ['a Windows switch and its value as two words', ['agent.exe', '/apikey', 'sk-live-abc']],
      ['a URL with a secret in its fragment', ['agent', '--url', 'https://h/cb#token=abc']],
      ['a URL with a secret on one line with a flag', ['agent', '--url https://h/?key=abc']],
    ])('finds a secret in %s', (_case, words) => {
      // Act
      const found = signs.wordsCarrySecret(words);

      // Assert
      expect(found).toBe(true);
    });

    it.each([
      ['a user and password', 'https://u:p@h/openapi.json'],
      ['a secret query parameter', 'https://h/openapi.json?api_key=abc'],
      ['a secret parameter in its fragment', 'https://h/callback#access_token=abc&state=1'],
    ])('finds a secret in a URL with %s', (_case, address) => {
      // Act
      const found = signs.urlCarriesSecret(address);

      // Assert
      expect(found).toBe(true);
    });
  });
});
