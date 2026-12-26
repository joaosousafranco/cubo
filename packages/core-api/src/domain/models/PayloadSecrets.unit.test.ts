import { PayloadSecrets } from './PayloadSecrets';

const secrets = new PayloadSecrets();
const OFFICE_TOKEN = 'officeTokenOfficeTokenOfficeToken1234';

describe('PayloadSecrets', () => {
  describe('happy path', () => {
    it('leaves plain text alone and counts nothing hidden', () => {
      // Arrange & Act
      const result = secrets.hide('Login page fails on Safari', []);

      // Assert
      expect(result).toEqual({ text: 'Login page fails on Safari', hidden: 0 });
    });

    it.each([
      [
        'a private key block',
        '-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----',
      ],
      ['a bearer token', 'Bearer abcdefghijklmnop1234'],
      [
        'a JWT',
        'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
      ],
      ['an API key shape', 'sk-abcdefghijklmnopqrstuvwx'],
      ['a GitHub token', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'],
      ['an AWS key id', 'AKIAABCDEFGHIJKLMNOP'],
      ['a source secret of the office', 'evs_abcdef0123456789'],
    ])('hides %s', (_name, value) => {
      // Arrange
      const text = `before ${value} after`;

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: 'before [hidden] after', hidden: 1 });
    });

    it.each([
      ['an escaped tab', JSON.stringify('Bearer\tabcdefghijklmnop1234')],
      ['an escaped line break', JSON.stringify('Bearer\nabcdefghijklmnop1234')],
      ['an escaped carriage return', JSON.stringify('Bearer\rabcdefghijklmnop1234')],
      ['several spaces', JSON.stringify('Bearer   abcdefghijklmnop1234')],
    ])('hides a bearer token after %s in JSON text', (_name, json) => {
      // Arrange
      const text = `{"note":${json}}`;

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: '{"note":"[hidden]"}', hidden: 1 });
    });

    it('hides a Basic authorization header, with the value on the next line too', () => {
      // Arrange
      const text =
        'a Authorization: Basic dXNlcjpwYXNzd29yZA== b\nauthorization: basic\\ndXNlcjpwYXNz';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: 'a [hidden] b\n[hidden]', hidden: 2 });
    });

    it('leaves the word Basic alone when no authorization header holds it', () => {
      // Arrange & Act
      const result = secrets.hide('Basic information about the build', []);

      // Assert
      expect(result).toEqual({ text: 'Basic information about the build', hidden: 0 });
    });

    it('hides a Cookie header up to the end of its line, with every cookie in it', () => {
      // Arrange
      const text = 'GET /\nCookie: session=abc123; theme=dark\nHost: x\nSet-Cookie: id=9; Path=/';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: 'GET /\n[hidden]\nHost: x\n[hidden]', hidden: 2 });
    });

    it('hides a Cookie header inside JSON text, up to the end of the string', () => {
      // Arrange
      const text = JSON.stringify({ raw: 'Cookie: session=abc123; theme=dark\nHost: x' });

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: '{"raw":"[hidden]\\nHost: x"}', hidden: 1 });
    });

    it.each([
      ['authorization', 'authorization: abc123'],
      ['cookie', 'cookie=abc123'],
      ['credential', '"credential": "abc123"'],
      ['credentials', 'credentials=abc123'],
      ['pwd', 'pwd: abc123'],
      ['auth', 'auth: abc123'],
      ['x-auth', 'x-auth=abc123'],
      ['oauth', '"oauth":"abc123"'],
    ])('hides the value of a key named %s', (_name, text) => {
      // Arrange & Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result.hidden).toBe(1);
      expect(result.text).not.toContain('abc123');
    });

    it.each([['author: Ada'], ['authority: the maintainers'], ['authors=Ada']])(
      'leaves the key in %j alone, which only starts like auth',
      (text) => {
        // Arrange & Act
        const result = secrets.hide(text, []);

        // Assert
        expect(result).toEqual({ text, hidden: 0 });
      },
    );

    it.each([
      ['key-', 'key-'.repeat(16_384)],
      ['password-key', 'password-key'.repeat(5_500)],
      ['a key name with no end', `${'k'.repeat(65_000)}token`],
      ['private key openers', '-----BEGIN PRIVATE KEY-----'.repeat(2_400)],
      ['bearers', 'Bearer '.repeat(9_000)],
      ['key names followed by a quote', 'api_key"'.repeat(8_000)],
      ['a value of quotes with a word at its end', `key=a${"'".repeat(64_000)}a`],
      ['a value of backslashes with a word at its end', `key=a${'\\'.repeat(64_000)}a`],
      ['values that open a quote and never close it', 'key:"'.repeat(12_000)],
    ])('reads 64 KB of %s in a blink, as a text that is not a secret', (_name, text) => {
      // Arrange & Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result.text.length).toBeGreaterThan(0);
    });

    it('hides the whole value of a key named like a secret even when part of it was hidden as a shape first', () => {
      // Arrange
      const text = JSON.stringify({
        cookie:
          'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9; sid=abc',
        credentials: 'AKIAABCDEFGHIJKLMNOP:wJalrXUtnFEMI',
      });

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: '{"cookie":[hidden],"credentials":[hidden]}', hidden: 4 });
    });

    it('hides a value that holds another key as one value, and leaves a key with no value alone', () => {
      // Arrange
      const text = 'token=abc:password=x; secret: , key:';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: 'token=[hidden]; secret: , key:', hidden: 1 });
    });

    it('counts a value once when it was hidden by an earlier pass and is hidden again', () => {
      // Arrange
      const first = secrets.hide(JSON.stringify({ note: 'token: abc123' }), []);

      // Act
      const again = secrets.hide(first.text, []);

      // Assert
      expect([first.hidden, again]).toEqual([1, { text: first.text, hidden: 0 }]);
    });

    it('hides the value of a key named like a password, secret, token or key', () => {
      // Arrange
      const text = 'password: hunter2 and "api_key": "abc123" and secret=xyz';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({
        text: 'password: [hidden] and "api_key": [hidden] and secret=[hidden]',
        hidden: 3,
      });
    });

    it('hides a secret in JSON held inside a JSON string, and a value with an escaped quote', () => {
      // Arrange
      const nested = JSON.stringify({ note: '{"token":"abc123"}' });
      const quoted = JSON.stringify({ password: 'ab"cd' });

      // Act
      const results = [secrets.hide(nested, []), secrets.hide(quoted, [])];

      // Assert
      expect(results).toEqual([
        { text: '{"note":"{\\"token\\":[hidden]}"}', hidden: 1 },
        { text: '{"password":[hidden]}', hidden: 1 },
      ]);
    });

    it('counts a value once when its shape and its key name both match', () => {
      // Arrange & Act
      const result = secrets.hide('secret=evs_abcdef0123456789', []);

      // Assert
      expect(result).toEqual({ text: 'secret=[hidden]', hidden: 1 });
    });

    it('always hides the secrets of the office, wherever they sit', () => {
      // Arrange
      const text = `the token is ${OFFICE_TOKEN}, said twice: ${OFFICE_TOKEN}`;

      // Act
      const result = secrets.hide(text, [OFFICE_TOKEN]);

      // Assert
      expect(result).toEqual({ text: 'the token is [hidden], said twice: [hidden]', hidden: 2 });
    });

    it('ignores empty and very short office secrets, which would hide ordinary words', () => {
      // Arrange & Act
      const result = secrets.hide('a b c', ['', 'a', 'abc']);

      // Assert
      expect(result).toEqual({ text: 'a b c', hidden: 0 });
    });
  });
});
