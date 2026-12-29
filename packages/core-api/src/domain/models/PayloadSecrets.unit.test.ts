import { MixedRunShape } from './MixedRunShape';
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
      ['a fine-grained GitHub token', 'github_pat_11ABCDEFG0abcdefghij_klmnopqrstuvwxyz0123456789'],
      ['a source secret of the office', 'evs_abcdef0123456789'],
      ['a source signing key of the office', 'evk_abcdef0123456789'],
    ])('hides %s', (_name, value) => {
      // Arrange
      const text = `before ${value} after`;

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: 'before [hidden] after', hidden: 1 });
    });

    it('hides everything up to the end of a private key whose BEGIN line is missing', () => {
      // Arrange
      const text = 'MIIEowIBAAKC\nAQEA7z\n-----END RSA PRIVATE KEY-----\ndone';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: '[hidden]\ndone', hidden: 1 });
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
      expect(result).toEqual({
        text: '{"cookie":"[hidden]","credentials":"[hidden]"}',
        hidden: 4,
      });
    });

    it('hides the rest of the line after a key outside JSON, and leaves a key with no value alone', () => {
      // Arrange
      const text = 'token=abc:password=x; secret: , key:\nsecret:';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: 'token=[hidden]\nsecret:', hidden: 1 });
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
      const text = ['password: hunter2', '"api_key": "abc123"', 'secret=xyz'].join('\n');

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({
        text: 'password: [hidden]\n"api_key": "[hidden]"\nsecret=[hidden]',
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
        { text: '{"note":"{\\"token\\":\\"[hidden]\\"}"}', hidden: 1 },
        { text: '{"password":"[hidden]"}', hidden: 1 },
      ]);
    });

    it('hides a private key whole, and the text around it stays', () => {
      // Arrange
      const text = 'a -----BEGIN PRIVATE KEY-----\nMIIE\nabc\n-----END PRIVATE KEY----- b';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: 'a [hidden] b', hidden: 1 });
    });

    it('hides a private key whose body is longer than 20,000 characters', () => {
      // Arrange
      const body = 'A'.repeat(30_000);
      const text = `x -----BEGIN RSA PRIVATE KEY-----${body}-----END RSA PRIVATE KEY----- y`;

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: 'x [hidden] y', hidden: 1 });
    });

    it('hides from a BEGIN with no END to the end of the text', () => {
      // Arrange
      const text = 'before -----BEGIN EC PRIVATE KEY-----\nMIIE\nmore text';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: 'before [hidden]', hidden: 1 });
    });

    it('leaves a BEGIN marker alone that is not a private key, and a mismatched label', () => {
      // Arrange
      const text =
        '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE----- -----BEGIN lower PRIVATE KEY-----';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text, hidden: 0 });
    });

    it.each([
      ['a whole key', '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----'],
      [
        'two whole keys',
        '-----BEGIN PRIVATE KEY-----\na\n-----END PRIVATE KEY----- x -----BEGIN PRIVATE KEY-----\nb\n-----END PRIVATE KEY-----',
      ],
    ])('hides the rest of a cut key that comes after %s', (_name, keys) => {
      // Arrange
      const text = `${keys}\nMIIEowIBAAKC\nAQEA7z\n-----END RSA PRIVATE KEY-----\ndone`;

      // Act
      const { text: shown } = secrets.hide(text, []);

      // Assert
      expect(shown).not.toContain('MIIE');
      expect(shown).not.toContain('AQEA');
      expect(shown.endsWith('\ndone')).toBe(true);
    });

    it('hides a cut key before the BEGIN of the next one, and keeps what follows that one', () => {
      // Arrange
      const key = '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----';
      const text = `${key}\nMIIE\n-----END PRIVATE KEY-----\n${key} after`;

      // Act
      const hidden = secrets.hide(text, []);

      // Assert
      expect(hidden).toEqual({ text: '[hidden][hidden]\n[hidden] after', hidden: 3 });
    });

    it('hides two private keys one by one', () => {
      // Arrange
      const key = '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----';

      // Act
      const result = secrets.hide(`${key} and ${key}`, []);

      // Assert
      expect(result).toEqual({ text: '[hidden] and [hidden]', hidden: 2 });
    });

    it.each([
      ['openers with no end', '-----BEGIN PRIVATE KEY-----'.repeat(2_400)],
      ['BEGIN markers and the label far away', `${'-----BEGIN '.repeat(5_800)}PRIVATE KEY-----`],
      [
        'BEGINs and ENDs of other labels',
        '-----BEGIN PRIVATE KEY-----x-----END -----'.repeat(1_500),
      ],
    ])('reads 64 KB of %s in a single pass', (_name, text) => {
      // Arrange & Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result.text.length).toBeLessThan(text.length);
    });

    it.each([
      [
        'an object value',
        '{"credentials":{"user":"bob","pass":"hunter2"}}',
        '{"credentials":"[hidden]"}',
      ],
      ['an array value', '{"secrets":["aaa111","bbb222"]}', '{"secrets":"[hidden]"}'],
      [
        'a nested value with brackets inside strings',
        '{"token":{"a":"}]","b":["\\"x"]},"keep":1}',
        '{"token":"[hidden]","keep":1}',
      ],
      [
        'a string with an escaped quote',
        '{"password":"ab\\"cd","keep":1}',
        '{"password":"[hidden]","keep":1}',
      ],
      ['a number', '{"token":12345,"keep":1}', '{"token":"[hidden]","keep":1}'],
      [
        'a boolean last in the object',
        '{"keep":1,"secret":true}',
        '{"keep":1,"secret":"[hidden]"}',
      ],
      ['a null in an array', '[{"token":null},{"keep":1}]', '[{"token":"[hidden]"},{"keep":1}]'],
      [
        'JSON held inside a JSON string',
        JSON.stringify({ note: JSON.stringify({ credentials: { user: 'bob', pass: 'x' } }) }),
        JSON.stringify({ note: JSON.stringify({ credentials: '[hidden]' }) }),
      ],
      [
        'text held inside a JSON string, after a key with no quotes',
        JSON.stringify({ note: 'token: abc123' }),
        JSON.stringify({ note: 'token: [hidden]' }),
      ],
      [
        'an object after a key with no quotes, inside a JSON string',
        JSON.stringify({ note: 'secrets: {"a":"b"} done', keep: 1 }),
        JSON.stringify({ note: 'secrets: [hidden] done', keep: 1 }),
      ],
      [
        'a line break after a key with no quotes, inside a JSON string',
        JSON.stringify({ note: 'password: hunter2\nnext line' }),
        JSON.stringify({ note: 'password: [hidden]\nnext line' }),
      ],
      [
        'a tab and a backslash after a key with no quotes, inside a JSON string',
        JSON.stringify({ note: 'password: a\tb\\c', keep: 1 }),
        JSON.stringify({ note: 'password: [hidden]', keep: 1 }),
      ],
    ])('hides %s whole and keeps valid JSON valid', (_name, input, expected) => {
      // Arrange & Act
      const result = secrets.hide(input, []);

      // Assert
      expect(result.text).toBe(expected);
      expect(() => JSON.parse(result.text)).not.toThrow();
      expect(result.hidden).toBe(1);
    });

    it.each([
      ['pass', '{"pass":"x1y2z3"}'],
      ['user_pass', '{"user_pass":"x1y2z3"}'],
      ['userPass', '{"userPass":"x1y2z3"}'],
      ['session', '{"session":"x1y2z3"}'],
      ['sessionId', '{"sessionId":"x1y2z3"}'],
      ['jwt', '{"jwt":"x1y2z3"}'],
      ['sid', '{"sid":"x1y2z3"}'],
      ['connect_sid', '{"connect_sid":"x1y2z3"}'],
      ['bearer', '{"bearer":"x1y2z3"}'],
      ['signature', '{"signature":"x1y2z3"}'],
      ['x-signature', 'x-signature: x1y2z3'],
    ])('hides the value of a key named %s', (_name, text) => {
      // Arrange & Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result.hidden).toBe(1);
      expect(result.text).not.toContain('x1y2z3');
    });

    it.each([
      ['{"404":"yes"}'],
      ['{"passed":"yes"}'],
      ['{"inside":"yes"}'],
      ['{"side":"yes"}'],
      ['{"compass":"yes"}'],
    ])('leaves the key in %j alone, which only holds pass or sid inside a word', (text) => {
      // Arrange & Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text, hidden: 0 });
    });

    it.each([
      [
        'a shape hidden inside the value',
        'credentials=AKIAABCDEFGHIJKLMNOP:wJalrXUtnFEMI',
        'credentials=[hidden]',
      ],
      ['a bracket that opens the value', 'password=[x]Secret9', 'password=[hidden]'],
      ['a brace that opens the value', 'token={a}b2c3d4 rest', 'token=[hidden]'],
      ['a value that follows a hidden mark', 'secret=[hidden]more', 'secret=[hidden]'],
    ])(
      'hides what follows a balanced start after a key with no quotes: %s',
      (_name, text, expected) => {
        // Arrange & Act
        const result = secrets.hide(text, []);

        // Assert
        expect(result.text).toBe(expected);
      },
    );

    it.each([
      [
        'a single-quoted value with a space',
        `{"token":'abc def',"keep":1}`,
        `{"token":"[hidden]","keep":1}`,
      ],
      [
        'a single-quoted value that never closes',
        `{"token":'abc def\nnext`,
        `{"token":"[hidden]"\nnext`,
      ],
      ['a value that starts with a backslash', '{"token":\\x41bc def}', '{"token":"[hidden]"'],
    ])('hides %s after a quoted key', (_name, text, expected) => {
      // Arrange & Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result.text).toBe(expected);
    });

    it('hides the rest of the line of a log line that starts with a bracket, whatever quotes the password holds', () => {
      // Arrange
      const text = '[INFO] login password: a"b rest of it\nnext';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result.text).toBe('[INFO] login password: [hidden]\nnext');
    });

    it('hides a value that never closes to the end of its line when it stays inside a JSON string', () => {
      // Arrange
      const text = JSON.stringify({ note: 'token: {oops', keep: 1 });

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result.text).toBe(JSON.stringify({ note: 'token: [hidden]', keep: 1 }));
    });

    it('hides a bare value after a quoted key up to the next separator', () => {
      // Arrange
      const text = '{"token": abc123 , "keep": 1}';

      // Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result).toEqual({ text: '{"token": "[hidden]" , "keep": 1}', hidden: 1 });
    });

    it.each([
      ['objects that never close', 'key:{'.repeat(12_000)],
      ['arrays that never close', 'secret=['.repeat(9_000)],
      ['strings that never close', '{"token":"'.repeat(6_000)],
      ['lines that open an object and never close it', 'key:{\n'.repeat(10_000)],
      ['deep objects', `{"token":${'{"a":'.repeat(10_000)}1${'}'.repeat(10_000)}}`],
    ])('reads 64 KB of %s in a single pass', (_name, text) => {
      // Arrange & Act
      const result = secrets.hide(text, []);

      // Assert
      expect(result.hidden).toBeGreaterThan(0);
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

  describe('error handling, a JSON web token', () => {
    const METHODS: readonly [string, (text: string) => string][] = [
      ['hide', (text) => secrets.hide(text, []).text],
      ['hideKnown', (text) => secrets.hideKnown(text, [])],
    ];
    const token = `eyJ${'a'.repeat(4_000)}.bbbbbbbb.cccccccc`;

    it.each(METHODS)('%s hides one however long its header is', (_name, hide) => {
      // Act
      const shown = hide(`before ${token} after`);

      // Assert
      expect(shown).toBe('before [hidden] after');
    });

    it.each(METHODS)('%s hides one glued after other text', (_name, hide) => {
      // Act
      const shown = [hide(`id-${token}`), hide(`-eyJ-eyJ.${token}`), hide(`a.${token}`)];

      // Assert
      expect(shown).toEqual(['id-[hidden]', '-eyJ-eyJ.[hidden]', 'a.[hidden]']);
    });
  });
});

describe('PayloadSecrets, keys told from names by what they hold', () => {
  it('looks for them through MixedRunShape, which reads each run once', () => {
    // Arrange
    const replaced = vi.spyOn(MixedRunShape.prototype, 'replaced');
    const apiKey = `sk-${'Ab1x'.repeat(10)}`;
    const chatToken = `xoxb-${'1234567890'.repeat(3)}`;

    // Act
    secrets.hideKnown(`${apiKey} ${chatToken}`, []);

    // Assert
    expect(replaced.mock.results.map(({ value }) => value)).toEqual([
      `[hidden] ${chatToken}`,
      // The fine-grained GitHub token's pass finds none here.
      `[hidden] ${chatToken}`,
      '[hidden] [hidden]',
    ]);
  });

  it('hideKnown hides a fine-grained repository token and keeps what the command does', () => {
    // Arrange
    const token = ['github', 'pat', 'a1B2c3D4e5F6g7H8i9J0', 'k'.repeat(20)].join('_');

    // Act
    const shown = new PayloadSecrets().hideKnown(`push --token ${token} origin`, []);

    // Assert
    expect(shown).toBe('push --token [hidden] origin');
  });

  describe('text that must keep all the rest', () => {
    it.each([
      ['with no digit', 'github_pat_Migration_Guide_for_the_whole_engineering_team'],
      ['with no capital', 'github_pat_rotation_runbook_2026_for_every_service_account'],
    ])('leaves alone a name %s that starts like a fine-grained GitHub token', (_case, name) => {
      // Arrange & Act
      const result = secrets.hideKnown(name, []);

      // Assert
      expect(result).toBe(name);
    });
  });
});

describe('PayloadSecrets, tokens known by their start', () => {
  it.each<[string, string]>([
    ['a package registry’s', `npm_${'A1b2'.repeat(9)}`],
    ['a code host’s', `glpat-${'A1b2'.repeat(5)}`],
    ['a cloud key', `AIza${'A1b2'.repeat(8)}A1b`],
    ['a payment key', `sk_live_${'A1b2'.repeat(6)}`],
  ])('hides %s from any outside text', (_case, token) => {
    // Act
    const { text } = new PayloadSecrets().hide(`use ${token} now`, []);

    // Assert
    expect(text).toBe('use [hidden] now');
  });
});
