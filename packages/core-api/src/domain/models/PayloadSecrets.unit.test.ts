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
