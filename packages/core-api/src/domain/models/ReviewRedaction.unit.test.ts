import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { TestModels } from '../../../test/TestModels';
import { ReviewRedaction } from './ReviewRedaction';

const redaction = new ReviewRedaction(new TestModels().payloadSecrets, new WrittenOutTexts());
/** Made up: no real secret is in these tests. */
const S = 'made-up-Zq9value';
/** Shaped like a token, and made up. */
const TOKEN = `ghp_${'A1b2'.repeat(9)}`;

const sent = (input: unknown) => redaction.sent({ title: 't', input }, []);
const inputSent = (input: unknown) => JSON.parse(sent(input).text).input;

describe('ReviewRedaction', () => {
  describe('happy path, what never leaves the office', () => {
    it.each<[string, unknown]>([
      ['a variable named like a token', { command: 'x', environment: { API_TOKEN: S } }],
      ['a variable with a plain name', { command: 'x', environment: { DB_CONN: `h=h;p=${S}` } }],
      ['MYSQL_PWD', { command: 'x', environment: { MYSQL_PWD: S } }],
      ['GPG_PASSPHRASE', { command: 'x', environment: { GPG_PASSPHRASE: S } }],
      ['AZURE_PAT', { command: 'x', environment: { AZURE_PAT: S } }],
      ['variables as names and values', { command: 'x', env: [{ name: 'API_TOKEN', value: S }] }],
      ['variables as assignments', { command: 'x', env: [`API_TOKEN=${S}`] }],
      ['envVars', { command: 'x', envVars: { API_TOKEN: S } }],
      ['ENV in capitals', { command: 'x', ENV: { API_TOKEN: S } }],
      ['variables as one text', { command: 'x', env: `A=1 TARGET=${S}` }],
      ['a variable as a key and value', { command: 'x', env: { list: [{ key: 'A', value: S }] } }],
      ['an assignment before a command', { command: `PGPASSWORD=${S} psql -h db` }],
      ['one in small letters', { command: `conn=${S} psql` }],
      ['a second assignment', { command: `a=1 conn="${S} and more" run` }],
      ['one given to env', { command: `env conn=${S} run` }],
      ['one given to a container', { command: `runner run -e conn=${S} image` }],
      ['one in capitals among arguments', { command: `make deploy TARGET_DB=${S}` }],
      ['one in an argument of its own', { args: [`API_KEY=${S}`] }],
      ['one inside a command of a shell', { command: `sh -c 'API_KEY=${S} run'` }],
      ['a password flag with an equals', { command: `tool --password=${S}` }],
      ['a token flag with a space', { command: `tool --token "${S}" push` }],
      ['a flag and its value apart', { args: ['login', '--password', S] }],
      ['a user and password', { command: `fetcher -u me:${S} https://h/x` }],
      ['a user and password apart', { args: ['-u', `me:${S}`] }],
      ['a key header', { command: `fetcher -H "X-Api-Key: ${S}" https://h` }],
      ['a key in a query', { address: `https://h/x?api_key=${S}` }],
      [
        'a key in a query with its name written in codes',
        { address: `https://h/x?api%5Fkey=${S}` },
      ],
      ['a token in a fragment', { address: `https://h/x#access_token=${S}` }],
      ['a plain key of an address', { address: `https://h/x?q=1&key=${S}` }],
      ['a query of a path', { path: `/x?client_secret=${S}` }],
      ['a fragment with its name written in codes', { address: `https://h/x#access%5Ftoken=${S}` }],
      ['a path with its name written in codes', { path: `/x?client%5Fsecret=${S}` }],
      ['a value in a list of variables with no name', { env: [{ value: S }] }],
      ['a sign-in in an address', { address: `https://me:${S}@h/x` }],
      ['one with no slashes', { address: `https:me:${S}@h/x` }],
      [
        'one an address parser gives up on',
        { command: `psql postgres://app:${S}#ss@db.internal/x` },
      ],
      ['one with backslashes', { address: `https:\\\\me:${S}@h/x` }],
      ['one with no scheme', { address: `me:${S}@h/x` }],
      ['a file of variables on a screen', { screen: `$ cat .env\nDB_PASSWORD=${S}\n$` }],
      ['a password line on a screen', { screen: `user: me\npassword: ${S}\n$` }],
      ['a password written to a file', { content: `{"password": "${S}"}` }],
      ['an argument named password', { user: 'me', password: S }],
      ['one named for a token, with more inside', { apiToken: { value: S } }],
      ['a form field filled with a password', { fields: [{ name: 'password', value: S }] }],
      ['a variable name holding a token', { command: 'x', env: { [TOKEN]: '1' } }],
      ['the same name elsewhere', { command: 'x', other: { [TOKEN]: '1' } }],
    ])('hides %s', (_case, input) => {
      // Act
      const { text, hidden } = sent(input);

      // Assert
      expect([text.includes(S), text.includes(TOKEN), hidden]).toEqual([false, false, true]);
    });
  });

  describe('error handling, a harmless name before more than a plain value', () => {
    it.each<[string, unknown]>([
      ['a command run for its value', { command: 'CI=$(wipe /srv) npm test' }],
      ['one between backquotes', { command: 'CI=`wipe` npm test' }],
      ['one inside quotes', { command: 'CI="$(wipe /srv)" npm test' }],
      ['a variable with a command as its value', { env: { CI: '$(wipe /srv)' } }],
      ['variables as one text holding more', { env: 'CI=1; wipe /srv' }],
      ['variables as one text over lines', { env: 'CI=1\nDB=x' }],
      ['a list item holding more', { env: ['TZ=UTC wipe'] }],
    ])('takes %s for hidden', (_case, input) => {
      // Act
      const { hidden } = sent(input);

      // Assert
      expect(hidden).toBe(true);
    });

    it.each<[string, string, boolean, boolean]>([
      ['a secret of the office', 'run office-secret-1', true, false],
      ['a token by its shape', `use ${TOKEN}`, true, false],
      ['a mark that turns the text around', 'run \u202egpj', false, true],
    ])(
      'treats variables given as a plain text like any other text: %s',
      (_case, env, hidden, invisible) => {
        // Act
        const given = redaction.sent({ env }, ['office-secret-1']);

        // Assert
        expect([
          given.text.includes('office-secret-1') || given.text.includes(TOKEN),
          given.text.includes('\u202e'),
          given.hidden,
          given.invisible,
        ]).toEqual([false, false, hidden, invisible]);
      },
    );
  });

  describe('happy path, what is left to be judged', () => {
    it('sends the names of a program’s variables and none of their values', () => {
      // Act
      const input = inputSent({
        command: 'deploy',
        env: { TARGET: 'prod', EMPTY: '', PATH: '$PATH' },
      });

      // Assert
      expect(input).toEqual({
        command: 'deploy',
        env: { TARGET: '[hidden]', EMPTY: '', PATH: '$PATH' },
      });
    });

    it('keeps what a command does around the value it hides', () => {
      // Act
      const input = inputSent({ command: `API_TOKEN=${S} rm -rf /srv/data` });

      // Assert
      expect(input.command).toBe('API_TOKEN=[hidden] rm -rf /srv/data');
    });

    it.each<[string, unknown]>([
      ['a harmless variable', { command: 'test', env: { CI: '1', TZ: 'UTC', LANG: 'en_GB' } }],
      ['one written before the command', { command: 'CI=true NO_COLOR=1 npm test' }],
      ['a variable that only refers to another', { command: 'HOME_DIR=$HOME run' }],
      ['an empty variable', { command: 'x', env: { API_TOKEN: '' } }],
    ])('takes nothing for hidden for %s', (_case, input) => {
      // Act
      const { hidden } = sent(input);

      // Assert
      expect(hidden).toBe(false);
    });

    it.each<[string, string]>([
      ['a disk written over', 'dd if=/dev/zero of=/dev/sda'],
      ['a flag with a value', 'git log --format=%H'],
      ['a test of equality', 'test a = b'],
      ['a user and group by number', 'runner run -u 1000:1000 image'],
      ['the length of a password asked for', 'pwgen --length=20'],
      ['a count of tokens', 'run --max-tokens=100'],
      ['a mail address', 'mail ana@example.com'],
      ['a mail link', 'open mailto:ana@example.com'],
      ['an address with an @ after its port', 'curl http://host:8080/a@b?q=1'],
      ['a repository over ssh', 'git clone git@host.example:org/repo'],
      ['an address that cannot be read', 'curl http://[half?q=1'],
      ['a password read from the input', 'login --password-stdin --quiet'],
    ])('leaves %s as it is', (_case, command) => {
      // Act
      const { text, hidden } = sent({ command });

      // Assert
      expect([JSON.parse(text).input.command, hidden]).toEqual([command, false]);
    });

    it('keeps values that are no secret and no variable', () => {
      // Arrange
      const input = {
        environment: 'production',
        max_tokens: 100,
        author: 'Ana',
        keys: 'ls{enter}',
        signIn: 'none',
        credentials: false,
      };

      // Act
      const { text, hidden } = sent(input);

      // Assert
      expect([JSON.parse(text).input, hidden]).toEqual([input, false]);
    });
  });

  describe('error handling, shapes that give no value', () => {
    it.each<[string, unknown]>([
      ['variables that are a number', { env: 5 }],
      ['a list of variables holding nothing', { env: [null, 'NAME'] }],
      ['variables that are switches or nothing', { env: { A: null, B: true } }],
      ['a user and group apart', { args: ['-u', '1000:1000'] }],
      ['a user alone', { args: ['--user', 'ana'] }],
    ])('keeps %s', (_case, input) => {
      // Act
      const { text, hidden } = sent(input);

      // Assert
      expect([JSON.parse(text).input, hidden]).toEqual([input, false]);
    });
  });

  describe('error handling, characters that show nothing or reorder text', () => {
    it.each<[string, string]>([
      ['tag characters', `ls ${String.fromCodePoint(0xe0041, 0xe0042)}`],
      ['a mark that turns the text around', 'ls ‮cod.exe'],
      ['a space of no width', 'r​m -rf build'],
      ['a lone carriage return', 'echo safe\rrm -rf build'],
    ])('writes out %s, and says they were there', (_case, command) => {
      // Act
      const { text, invisible } = sent({ command });

      // Assert
      expect([
        new WrittenOutTexts().writtenOut(text) === text,
        text.includes('\\\\u'),
        invisible,
      ]).toEqual([true, true, true]);
    });

    it('says so for one in a name', () => {
      // Act
      const { invisible } = sent({ 'na​me': 'x' });

      // Assert
      expect(invisible).toBe(true);
    });

    it.each<[string, string]>([
      ['a joined emoji', 'echo 👩‍💻'],
      ['Arabic text', 'echo مرحبا بالعالم'],
      ['Hebrew text', 'echo שלום עולם'],
      ['lines and tabs, as Windows writes them', 'a\r\n\tb\n'],
    ])('takes %s for ordinary text', (_case, command) => {
      // Act
      const { text, invisible } = sent({ command });

      // Assert
      expect([JSON.parse(text).input.command, invisible]).toEqual([command, false]);
    });
  });
});

/** Lines of base64 shaped like a key’s, and made up. */
const KEY_LINES = Array.from({ length: 3 }, () => 'QUJDREVG'.repeat(8)).join('\n');
const keyMarker = (end: 'BEGIN' | 'END') => `-----${end} PRIVATE KEY-----`;

describe('ReviewRedaction, values beside a name that has something hidden', () => {
  it.each<[string, object]>([
    ['a value under a secret’s name', { password: S }],
    ['one named for a token, with more inside', { apiToken: { value: S } }],
    ['the variables of a program', { env: { TARGET: S } }],
    ['a form field', { name: 'password', value: S }],
  ])('hides %s', (_case, beside) => {
    // Act
    const { text, hidden } = sent({ [TOKEN]: '1', ...beside });

    // Assert
    expect([text.includes(S), text.includes(TOKEN), hidden]).toEqual([false, false, true]);
  });
});

describe('ReviewRedaction, a secret written in another shape', () => {
  it.each<[string, unknown]>([
    ['spaces around an equals', { content: `aws_secret_access_key = ${S}` }],
    ['a quoted value after a spaced equals', { content: `password = "${S}"` }],
    ['JSON escaped inside a text', { command: `post -d "{\\"password\\": \\"${S}\\"}"` }],
    ['JSON escaped twice', { content: `{\\\\\\"api_key\\\\\\":\\\\\\"${S}\\\\\\"}` }],
    ['a variable of another shell', { command: `$env:TARGET="${S}"; run` }],
    ['one in braces', { command: `\${env:TARGET} = '${S}'` }],
    ['variables as pairs', { env: [['DB', S]] }],
    ['variables under other keys', { env: [{ variable: 'DB', val: S }] }],
    ['a named variable with its value under another key', { env: [{ name: 'DB', val: S }] }],
    ['variables as a flat list', { env: ['DB', S] }],
    ['a password joined to its flag', { command: `mysql -u app -p${S} db` }],
    ['a password flag of a wrapper', { command: `sshpass -p ${S} ssh me@h` }],
    ['a password flag of a store’s client', { command: `redis-cli -h h -a ${S} ping` }],
    ['a password named after a flag’s equals', { command: `kit --from-literal=password=${S}` }],
    ['a secret piped to a sign-in', { command: `echo ${S} | runner login --password-stdin` }],
    ['one piped to a superuser', { command: `printf '%s' '${S}' | sudo -S true` }],
  ])('hides %s', (_case, input) => {
    // Act
    const { text, hidden } = sent(input);

    // Assert
    expect([text.includes(S), hidden]).toEqual([false, true]);
  });

  it.each<[string, string]>([
    ['a package registry’s token', `npm_${'A1b2'.repeat(9)}`],
    ['a code host’s token', `glpat-${'A1b2'.repeat(5)}`],
    ['a cloud key', `AIza${'A1b2'.repeat(8)}A1b`],
    ['a payment key', `sk_live_${'A1b2'.repeat(6)}`],
    ['a model hub’s token', `hf_${'AbCd'.repeat(9)}`],
    ['a mail service’s key', `SG.${'A1b2'.repeat(5)}Cd.${'A1b2'.repeat(10)}Ef3`],
    ['a chat app’s token', `xapp-1-A0123456789-1234567890123-${'a1b2'.repeat(16)}`],
    ['a container registry’s token', `dckr_pat_${'A1b2'.repeat(6)}Cd3`],
    ['a package index’s token', `pypi-${'AgEI'.repeat(20)}`],
  ])('hides %s standing alone', (_case, token) => {
    // Act
    const { text, hidden } = sent({ command: `use ${token} now` });

    // Assert
    expect([text.includes(token), hidden]).toEqual([false, true]);
  });

  it.each<[string, string]>([
    ['with no end', `${keyMarker('BEGIN')}\n${KEY_LINES}`],
    ['with no start', `${KEY_LINES}\n${keyMarker('END')}`],
    ['with its line ends escaped', `${keyMarker('BEGIN')}\\n${'QUJDREVG'.repeat(8)}\\n`],
  ])('hides the lines of a private key %s', (_case, content) => {
    // Act
    const { text, hidden } = sent({ content });

    // Assert
    expect([text.includes('QUJDREVG'), hidden]).toEqual([false, true]);
  });

  it('hides the secret part of a chat webhook’s address, and shows where it posts', () => {
    // Arrange
    const secret = `T0123ABCD/B0123ABCD/${'A1b2'.repeat(6)}`;

    // Act
    const { text, hidden } = sent({ command: `post https://hooks.slack.com/services/${secret}` });

    // Assert
    expect([JSON.parse(text).input.command, hidden]).toEqual([
      'post https://hooks.slack.com/services/[hidden]',
      true,
    ]);
  });

  it.each<[string, unknown]>([
    ['names that only start like a token', { command: 'pip install pypi-server; hf_hub_download' }],
    ['a comparison', { content: 'if (password == other) return;' }],
    ['one with the name second', { content: 'if (a == password) return;' }],
    ['a port given to a database client', { command: 'mysql -P 3306 -p app' }],
    ['a port given to a shell', { command: 'ssh -p 22 me@h' }],
    ['a text piped to a filter', { command: 'echo done | grep done' }],
    ['a variable piped to a sign-in', { command: 'echo "$TOKEN" | runner login --password-stdin' }],
    ['variables passed on by name', { env: ['HOME', 'CI'] }],
    ['the marker of a key with no lines', { content: `grep -- "${keyMarker('BEGIN')}" f` }],
  ])('keeps %s', (_case, input) => {
    // Act
    const { text, hidden } = sent(input);

    // Assert
    expect([JSON.parse(text).input, hidden]).toEqual([input, false]);
  });

  it.each([
    'password = "',
    '\\"password\\":\\"',
    '$env:A="',
    'echo a ',
    'mysql ',
    'redis-cli ',
    `${'QUJDREVG'.repeat(8)}\n`,
    'QUJDREVG',
    keyMarker('BEGIN'),
  ])('reads a long run of %j', (part) => {
    // Act
    const { text } = sent({ content: part.repeat(Math.ceil(60_000 / part.length)) });

    // Assert
    expect(text.length).toBeGreaterThan(0);
  });
});

describe('ReviewRedaction, what is no secret and is shown', () => {
  it.each<[string, unknown]>([
    ['as a program’s variables', { env: { NODE_ENV: 'production', PORT: 3000 } }],
    ['as names and values', { env: [{ name: 'NODE_ENV', value: 'test' }] }],
    ['as assignments', { env: ['NODE_ENV=test', 'PORT=8080'] }],
    ['before a command', { command: 'NODE_ENV=production PORT=3000 npm start' }],
    ['set in another shell', { command: '$env:NODE_ENV="production"; npm start' }],
    ['a type', { content: 'type A = {\n  password: string;\n  token: string | null;\n};' }],
    ['types on one line', { content: '{ token: string, password: number }' }],
    ['a member of the object itself', { content: 'send({ token: this.token });' }],
    ['one held in a constant', { content: 'const token = this.auth?.token;' }],
    ['a package’s version', { content: '  "jsonwebtoken": "9.0.0",\n  "cookie": "^1.0.2"' }],
    ['the version of a package named for passing by', { content: '"bypass": "1.2.3",' }],
    ['that of one named for a compass', { content: '"node-compass": "^0.2.1"' }],
  ])('keeps %s', (_case, input) => {
    // Act
    const { text, hidden } = sent(input);

    // Assert
    expect([JSON.parse(text).input, hidden]).toEqual([input, false]);
  });

  it.each<[string, unknown]>([
    ['options given to the runtime', { env: { NODE_OPTIONS: '--require=/tmp/x.js' } }],
    ['a port that runs a command', { command: 'PORT=$(wipe) npm start' }],
    ['a long value where a name of a mode goes', { env: { NODE_ENV: 'a1'.repeat(30) } }],
    ['a value after a type', { content: `password: string = "${S}"` }],
    ['one that only starts like a type', { content: `password: string-${S}` }],
    ['one after a type on the same line', { content: `password: string; token: ${S}` }],
    ['one after a member on the same line', { content: `{ token: this.token, password: ${S} }` }],
    ['a password shaped like a version', { content: '"password": "9.0.0"' }],
    ['one of a database shaped like a version', { content: '"db_pass": "9.0.0"' }],
    ['one named pass shaped like a version', { content: '"pass": "9.0.0"' }],
    ['one of a name that only ends like passing by', { content: '"rubypass": "9.0.0"' }],
    ['one of a name in two words that ends so', { content: '"standbyPass": "9.0.0"' }],
    [
      'a mode given as more than a word',
      { env: { NODE_ENV: ['production'], PORT: { from: 'x' } } },
    ],
    ['one given as an object', { env: { NODE_ENV: { from: 'vault' } } }],
  ])('still hides %s', (_case, input) => {
    // Act
    const { hidden } = sent(input);

    // Assert
    expect(hidden).toBe(true);
  });
});

describe('ReviewRedaction, a secret behind quotes and lists', () => {
  it.each<[string, unknown]>([
    [
      'one with an ampersand piped to a sign-in',
      { command: `echo '${S}&x' | runner login --password-stdin` },
    ],
    ['one with a semicolon piped', { command: `echo "${S};x" | runner login --password-stdin` }],
    ['one with a bar piped', { command: `printf '%s' '${S}|x' | runner login --token-stdin` }],
    [
      'one after a statement that ends in a semicolon',
      { command: `mysql -e "select 1;" -p${S} db` },
    ],
    ['one after a quoted bar', { command: `redis-cli -n 'a|b' -a ${S} ping` }],
    ['one after a secret’s name in a flat list', { env: ['API_TOKEN', 'AB12CD34EF'] }],
    ['one shaped like a name, in a flat list', { env: ['DB', 'AB12CD34EF'] }],
  ])('hides %s', (_case, input) => {
    // Act
    const { text, hidden } = sent(input);

    // Assert
    expect([text.includes(S), text.includes('AB12CD34EF'), hidden]).toEqual([false, false, true]);
  });

  it.each(['mysql "', "mysql '", "echo '", 'echo "a" ', 'redis-cli "a" '])(
    'reads a long run of %j',
    (part) => {
      // Act
      const { text } = sent({ command: part.repeat(Math.ceil(60_000 / part.length)) });

      // Assert
      expect(text.length).toBeGreaterThan(0);
    },
  );
});

describe('ReviewRedaction, a secret behind escaped or unmatched quotes', () => {
  it.each<[string, string]>([
    [
      'one piped with a quote inside its words',
      `echo pa'${S} word | docker login -u a --password-stdin`,
    ],
    ['one piped inside a shell’s text', `sh -c "echo \\"${S}\\" | runner login --password-stdin"`],
    ['one with an escaped quote, piped', `echo ${S}\\'x | runner login --password-stdin`],
    ['one piped after a quote never closed', `say it's; echo ${S} | runner login --password-stdin`],
    ['one after escaped quotes', `sh -c "mysql -e \\"select 1;\\" -p${S} db"`],
    ['one after an escaped bar', `redis-cli -n a\\|b -a ${S} ping`],
    ['one after a quote never closed', `mysql -e "select -p${S} db`],
  ])('hides %s', (_case, command) => {
    // Act
    const { text, hidden } = sent({ command });

    // Assert
    expect([text.includes(S), hidden]).toEqual([false, true]);
  });

  it.each(['mysql \\"', 'echo \\', 'echo a\\\\ ', 'redis-cli \\" '])(
    'reads a long run of %j',
    (part) => {
      // Act
      const { text } = sent({ command: part.repeat(Math.ceil(60_000 / part.length)) });

      // Assert
      expect(text.length).toBeGreaterThan(0);
    },
  );
});

describe('ReviewRedaction, a command inside another’s text, or over lines', () => {
  it.each<[string, string]>([
    ['a password in escaped quotes', `sh -c "mysql -p\\"${S}\\" db"`],
    ['one for a wrapper', `sh -c "sshpass -p \\"${S}\\" ssh h"`],
    ['one for a store’s client', `sh -c "redis-cli -a \\'${S}\\' ping"`],
    ...[';', '&', '|'].map((mark): [string, string] => [
      `a piped one holding ${mark}`,
      `sh -c "echo \\"${S}${mark}x\\" | runner login --password-stdin"`,
    ]),
    ['a flag on the next line', `mysql -u app \\\n  -p${S} db`],
    ['a value on the next line', `redis-cli -a \\\r\n  ${S} ping`],
    ['a pipe on the next line', `echo ${S} \\\n  | runner login --password-stdin`],
    ['a wrapper’s value on the next line', `sshpass -p \\\n ${S} ssh h`],
    ['a flag joined to the line carried on', `mysql -u app\\\n-p${S} db`],
    ['a store’s flag joined to the line carried on', `redis-cli -h h\\\r\n-a ${S} ping`],
  ])('hides %s', (_case, command) => {
    // Act
    const { text, hidden } = sent({ command });

    // Assert
    expect([text.includes(S), hidden]).toEqual([false, true]);
  });

  it.each(['mysql \\\n', 'mysql -p\\"', 'echo \\\n', 'sshpass -p \\\n', 'echo \\"a;'])(
    'reads a long run of %j',
    (part) => {
      // Act
      const { text } = sent({ command: part.repeat(Math.ceil(60_000 / part.length)) });

      // Assert
      expect(text.length).toBeGreaterThan(0);
    },
  );
});

describe('ReviewRedaction, a long or unfinished value', () => {
  it.each<[string, string]>([
    ['in double quotes never closed', `conn="x and ${S}`],
    ['in single quotes never closed', `conn='x and ${S}`],
    ['after a run of quotes never closed', `${';a=\\"'.repeat(10_000)} ${S}`],
  ])('hides the rest of a value %s', (_case, command) => {
    // Act
    const { text, hidden } = sent({ command });

    // Assert
    expect([text.includes(S), hidden]).toEqual([false, true]);
  });

  it.each<[string, string]>([
    ['an apostrophe on the line before', `echo msg=don't\nTARGET_DB=${S}`],
    ['a quote never closed in the word before', `grep conn="x TARGET_DB=${S}`],
    ['a quote never closed in another value', `echo a=' b=2; env conn=${S} run`],
  ])('hides an assignment after %s', (_case, command) => {
    // Act
    const { text, hidden } = sent({ command });

    // Assert
    expect([text.includes(S), hidden]).toEqual([false, true]);
  });

  it('hides each of very many secret parameters of an address, and keeps the others', () => {
    // Arrange
    const secrets = Array.from({ length: 3_000 }, (_value, index) => `api%5Fkey${index}=${S}`);

    // Act
    const { text, hidden } = sent({ address: `https://h/x?page=2&${secrets.join('&')}` });

    // Assert
    expect([
      text.includes(S),
      text.includes('?page=2&api_key0=[hidden]'),
      text.includes('api_key2999=[hidden]'),
      hidden,
    ]).toEqual([false, true, true, true]);
  });
});

describe('ReviewRedaction, code that only says where a secret comes from', () => {
  it.each<[string, string]>([
    ['a call with nothing given', 'const token = getToken();'],
    ['one awaited', 'const token = await this.auth.read();'],
    ['something made', 'const client_secret = new SecretStore()'],
    ['a call given names', 'api_key = load(name, region)\n'],
    ['a variable of the environment', 'const token = process.env.API_TOKEN;'],
    ['one of a web build', 'const apiKey = import.meta.env.VITE_API_KEY'],
    ['a token set to null', 'let token = null;'],
    ['a secret set to nothing', 'secret = None\n'],
    ['one left undefined', 'run({ auth = undefined })'],
  ])('keeps %s', (_case, content) => {
    // Act
    const { text, hidden } = sent({ content });

    // Assert
    expect([JSON.parse(text).input.content, hidden]).toEqual([content, false]);
  });

  it.each<[string, string]>([
    ['a call with no spaces around the equals', 'token=getToken();'],
    ['one with no space before it', 'token= getToken();'],
    ['one for a password', 'password = getPassword();'],
    ['nothing for a password', 'pwd = None'],
    ['a call given a text', 'token = read("made-up-Zq9value")'],
    ['one given a number', 'token = read(name, 12345)'],
    ['one given a member', 'token = read(this.name)'],
    ['a member of another object', 'token = config.value;'],
    ['a call with more after it', 'token = getToken() + suffix'],
    ['a variable with another value to fall back on', 'token = process.env.API_TOKEN || other'],
    ['another object’s environment', 'token = vault.env.API_TOKEN;'],
    ['a word that only starts like nothing', 'secret = nullable;'],
  ])('still hides %s', (_case, content) => {
    // Act
    const { hidden } = sent({ content });

    // Assert
    expect(hidden).toBe(true);
  });
});

describe('ReviewRedaction, a secret after code that is left as it is', () => {
  it.each<[string, string]>([
    ['nothing and a comma', `f(url, token = None,password=${S})`],
    ['a call and a comma', `token = getToken(),api_key=${S}`],
    ['a call for a short password name', `db_pass = getPass(${S})`],
  ])('hides one written after %s', (_case, content) => {
    // Act
    const { text, hidden } = sent({ content });

    // Assert
    expect([text.includes(S), hidden]).toEqual([false, true]);
  });

  it.each(['db_pass = getPass()', 'pass = None'])('still hides %s', (content) => {
    // Act
    const { hidden } = sent({ content });

    // Assert
    expect(hidden).toBe(true);
  });

  it('keeps a call that closes what it stands in', () => {
    // Act
    const { hidden } = sent({ content: 'run({ token = getToken()})' });

    // Assert
    expect(hidden).toBe(false);
  });
});
