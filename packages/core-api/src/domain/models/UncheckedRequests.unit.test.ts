import { aHarness } from '../../../test/builders';
import { Browser } from './Browser';
import type { Harness } from './Harness';
import type { ReviewInput } from './ReviewInput';
import { MAX_REVIEW_INPUT } from './RuleReviewPolicy';
import { UncheckedRequests } from './UncheckedRequests';

const unchecked = new UncheckedRequests(new Browser());
const act = (tool: string): ReviewInput => ({ title: 'Act', tool, onceOnly: true });

describe('UncheckedRequests', () => {
  describe('happy path, the harness', () => {
    it.each<[string, Harness | undefined]>([
      ['that sends only titles, as Gemini CLI does', aHarness({ id: 'gemini-cli' })],
      ['with no mode in which it asks', aHarness({ id: 'opencode', modeMap: {} })],
      ['the office does not know', undefined],
    ])('does not check a request of a task on one %s', (_case, harness) => {
      // Act
      const cause = unchecked.causeFor(harness, undefined);

      // Assert
      expect(cause).toBe('harness');
    });

    it.each<[string, Harness]>([
      ['a manual mode', aHarness({ modeMap: { manual: 'default' } })],
      ['only a plan mode', aHarness({ modeMap: { plan: 'read-only' } })],
    ])('checks a request of one with %s', (_case, harness) => {
      // Act
      const cause = unchecked.causeFor(harness, { title: 'List' });

      // Assert
      expect(cause).toBeUndefined();
    });
  });

  describe('happy path, web actions', () => {
    it.each(['web_click', 'web_type', 'web_press', 'web_select', 'web_eval'])(
      'does not check %s yet',
      (tool) => {
        // Act
        const cause = unchecked.causeFor(aHarness(), act(tool));

        // Assert
        expect(cause).toBe('web-action');
      },
    );

    it.each<[string, ReviewInput]>([
      ['another of the office’s tools', act('terminal_run')],
      ['a request that names no tool', { title: 'Act', onceOnly: true }],
    ])('checks %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBeUndefined();
    });
  });

  describe('error handling, an address that acts on a page', () => {
    const go = (tool: 'web_open' | 'web_go', input: unknown): ReviewInput => ({
      title: 'Go',
      tool,
      input,
      onceOnly: true,
    });

    it.each<[string, ReviewInput]>([
      ['a script address', go('web_go', { to: 'javascript:document.forms[0].submit()' })],
      ['one in capitals', go('web_go', { to: '  JavaScript:alert(1)' })],
      ['one opened in a new tab', go('web_open', { address: 'javascript:alert(1)' })],
      ['one viewed as source', go('web_go', { to: 'view-source:javascript:alert(1)' })],
      ['a data address', go('web_open', { address: 'data:text/html,<script></script>' })],
      ['no address to read', go('web_go', {})],
      ['an input that is no object', go('web_open', 'x')],
    ])('does not check %s yet', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBe('web-action');
    });

    it.each<[string, ReviewInput]>([
      ['a web address', go('web_go', { to: 'https://example.com' })],
      ['a bare host', go('web_open', { address: 'localhost:3000/pay' })],
      ['a blank tab', go('web_open', { address: 'A blank page' })],
    ])('checks %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBeUndefined();
    });
  });

  describe('happy path, a web action held by its tool’s name, whoever asks', () => {
    const asked = (tool: string, input: unknown = {}): ReviewInput => ({
      title: 'Permission requested',
      tool,
      input,
    });

    it.each<[string, ReviewInput]>([
      ['the office’s web tool asked by a harness', { title: 'Act', tool: 'web_click' }],
      ['one under the office’s server', asked('mcp__cubo__web_eval')],
      ['one named with the server in front', asked('cubo_web_select')],
      ['a click of the test browser', asked('mcp__browser__browser_click')],
      ['a script of the test browser', asked('mcp__browser__browser_evaluate')],
      ['any other tool of the test browser', asked('mcp__browser__browser_snapshot')],
      ['a browser server the office does not know', asked('mcp__playwright__click')],
      ...['devtools', 'firefox', 'safari', 'cdp', 'computer-use'].map(
        (server): [string, ReviewInput] => [`a ${server} server`, asked(`mcp__${server}__click`)],
      ),
      ['another of them', asked('mcp__chrome-devtools__fill')],
      ['a browser tool under a server of another name', asked('mcp__qa__browser_type')],
      ['a browser tool with no server', asked('puppeteer_click')],
      ...['devtools', 'firefox', 'safari', 'cdp', 'computer_use', 'chrome', 'selenium'].map(
        (name): [string, ReviewInput] => [`a ${name} tool with no server`, asked(`${name}_click`)],
      ),
      ['such a tool under a neutral server', asked('mcp__qa__webdriver_open')],
      ['one only its title names', { title: 'mcp.playwright.click' }],
      [
        'one Codex describes by server and tool',
        { title: 'browser: browser_click', input: { server: 'browser', tool: 'browser_click' } },
      ],
      [
        'the office’s web tool as Codex describes it',
        { title: 'cubo: web_type', input: { server: 'cubo', tool: 'web_type', arguments: {} } },
      ],
      [
        'an approval that names only a browser server',
        { title: 'Approval', input: { serverName: 'browser' } },
      ],
      ['a step back', asked('web_go', { address: 'https://example.com', to: 'back' })],
      ['a step forward', asked('web_go', { to: ' Forward ' })],
      ['a reload', asked('mcp__cubo__web_go', { url: 'reload' })],
      ['a harness’s script address', asked('mcp__cubo__web_open', { url: 'javascript:alert(1)' })],
      [
        'a reload Codex describes',
        {
          title: 'cubo: web_go',
          input: { server: 'cubo', tool: 'web_go', arguments: { url: 'reload' } },
        },
      ],
    ])('does not check %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBe('web-action');
    });

    it.each<[string, ReviewInput]>([
      ['a tool of another server', asked('mcp__shop__publish')],
      ['hovering over a page', asked('mcp__cubo__web_hover')],
      ['reading a page', asked('mcp__cubo__web_read')],
      ['a harness going to an address', asked('mcp__cubo__web_go', { url: 'https://example.com' })],
      ['a command titled with the word browser', { title: 'open -a browser', tool: 'Bash' }],
      [
        'a server and tool that are no browser’s',
        { title: 'x', input: { server: 'shop', tool: 'list' } },
      ],
      ['an input whose server is no text', { title: 'x', input: { server: 1, tool: 'web_click' } }],
    ])('checks %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBeUndefined();
    });
  });

  describe('happy path, keys typed where a password is asked for', () => {
    const typed = (screen: string, parts: object = { keys: 'made-up-Zq9value' }): ReviewInput => ({
      title: 'Type',
      tool: 'terminal_send_keys',
      input: { folder: '/work', screen, ...parts },
      onceOnly: true,
    });

    it.each<[string, ReviewInput]>([
      ['a password prompt', typed('$ login\nPassword: ')],
      ['a prompt that names the user', typed('$ apply\n[apply] password for ana:\n\n')],
      ['a passphrase prompt', typed("Enter passphrase for key '/home/ana/.ssh/id':")],
      ['a token prompt', typed('Paste your token: ')],
      ['a prompt in Portuguese', typed('Palavra-passe: ')],
      ['a prompt in German', typed('Passwort: ')],
      ['a prompt in Spanish', typed('Contraseña: ')],
      ['a prompt in French', typed('Mot de passe : ')],
      ['a prompt in Portuguese that asks for a code', typed('Código de verificação: ')],
      ['a line run at the prompt', typed('Password: ', { command: 'made-up-Zq9value' })],
      ['a prompt that ends in an arrow', typed('Enter password (hidden) >')],
      ['a prompt that ends in words', typed('$ login\nType your password and press Enter')],
      ['a passphrase prompt with no mark', typed('Enter passphrase')],
      ['a PIN prompt with no mark', typed('Enter your PIN and press #')],
      ['a code prompt with no mark', typed('Type the verification code >')],
      ['a one-time code prompt in brackets', typed('One-time code (6 digits)')],
      ['a prompt in Portuguese with no mark', typed('Introduza a palavra-passe e prima Enter')],
      ['a prompt in German with an arrow', typed('Kennwort >')],
      ['a prompt in Spanish with no mark', typed('Escriba su contraseña')],
      ['a prompt in French with an arrow', typed('Mot de passe »')],
      ['a long line that names a password', typed(`Password ${'.'.repeat(5000)}`)],
      ['a token prompt that ends in an arrow', typed('token>')],
      ['a secret prompt that ends in an arrow', typed('Client secret >')],
      ['a key prompt that ends in an arrow', typed('Paste your API key > ')],
      ['a prompt for the pass phrase of a PEM file', typed('Enter PEM pass phrase:')],
      ['a prompt for the pass phrase of a key', typed('Enter pass phrase for key.pem:')],
      ['a prompt that shortens password', typed('Enter passwd:')],
      [
        'a prompt for the code of a device',
        typed('Enter MFA code for arn:aws:iam::123456789012:mfa/me:'),
      ],
      ['a prompt for a timed code', typed('Enter TOTP:')],
      ['a prompt for an authentication code', typed('Enter authentication code:')],
      ['a prompt for a second factor', typed('Two-factor code:')],
      ['a prompt for a second factor in short', typed('2FA code:')],
      ['a prompt for a security code', typed('Enter your security code:')],
      ['a prompt for a code used once', typed('Enter the one time code:')],
      ['a prompt in Portuguese written as two words', typed('Palavra passe:')],
      ['a question with the answer on the next line', typed('? Enter your password\n> ')],
      ['a question with a heavy arrow under it', typed('Enter your password\n❯ ')],
      ['a question with a thin arrow under it', typed('Enter your password\n› ')],
      ['output that names a token over an arrow', typed('Refreshed the token\n❯ ')],
      ['a prompt drawn in a box', typed('◆  Enter your password\n│  _\n└')],
      ['a prompt for a secret named with underscores', typed('Enter client_secret:')],
      ['a prompt that is only the name of a token', typed('access_token:')],
      ['a prompt for a variable that holds a token', typed('Enter GITHUB_TOKEN:')],
      ['a prompt for a variable named in Portuguese', typed('db_senha:')],
      ['a prompt for my password in Portuguese', typed('minhasenha:')],
      ['a prompt for a new password in Portuguese', typed('NovaSenha:')],
      ['a prompt for an old password in Portuguese', typed('oldsenha:')],
      ['a token question with a drawn field under it', typed('◆  Enter your token\n│  _\n└')],
      ['a token question with a prompt sign under it', typed('Paste your token\n> ')],
      ['a token prompt inside a box', typed('│ token: │')],
      ['a token question inside a box', typed('│ Enter your token │\n│ > │\n└──┘')],
    ])('does not check what is typed at %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBe('password');
    });

    it.each<[string, ReviewInput]>([
      ['a shell prompt', typed('$ ', { keys: 'ls' })],
      ['a folder whose name only holds a word for password', typed('~/desenhar $', { keys: 'ls' })],
      ['a folder of drawings, in Portuguese', typed('~/desenho $', { keys: 'ls' })],
      ['a screen of nothing but the marks of a prompt', typed('> ', { keys: 'ls' })],
      ['a password asked for earlier', typed('Password: \nWelcome\n$ ', { keys: 'ls' })],
      ['ordinary output over a heavy arrow prompt', typed('Tests passed\n❯ ', { keys: 'ls' })],
      ['ordinary output over a thin arrow prompt', typed('Tests passed\n› ', { keys: 'ls' })],
      ['a screen with nothing typed', typed('Password: ', {})],
      ['output that names a token', typed('Refreshed the token', { keys: 'ls' })],
      ['output that names a secret', typed('secret scan passed.', { keys: 'ls' })],
      ['output that names a key', typed('api_key loaded (1)', { keys: 'ls' })],
      ['a count of tokens', typed('token count: 12', { keys: 'ls' })],
      ['an arrow prompt that names nothing secret', typed('mysql>', { keys: 'ls' })],
      ['a word that only holds the letters of a PIN', typed('pinging host >', { keys: 'ls' })],
      ['an exit code', typed('Process exited with code 1', { keys: 'ls' })],
      [
        'a long line that names a token far from its end',
        typed(`token${'.'.repeat(5000)}>`, { keys: 'ls' }),
      ],
    ])('checks %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBeUndefined();
    });
  });

  describe('happy path, a command written to take a password', () => {
    const run = (input: unknown, title = 'Run'): ReviewInput => ({ title, tool: 'Bash', input });
    const command = (text: string) => run({ command: text });

    it.each<[string, ReviewInput]>([
      ['a password read from the input', command('login -u a --password-stdin')],
      ['a token read from the input', command('runner login --token-stdin < file')],
      ['a token given on the input', command('gh auth login --with-token < file')],
      ['passwords set from a list', command('cat users | chpasswd')],
      ['an administrator password from the input', command('echo x | sudo -S apt update')],
      ['one with its flags run together', command('sudo -kS true')],
      ['one after another flag and its value', command('sudo -u root -S id')],
      ['one with the long flag', command('sudo --stdin id')],
      ['one with the flag on the next line', command('sudo \\\n-S id')],
      ['a variable kept for a user', command('setx API_TOKEN x')],
      ['one kept by its Windows program', command('SETX.EXE NAME x /M')],
      ['one kept from a script', command("[Environment]::SetEnvironmentVariable('A','b','User')")],
      ['a container sign-in', command('docker login -u a -p x ghcr.io')],
      ['one with a semicolon in quotes', command('docker login -u "a;b" -p x')],
      ['one with a bar in quotes', command("docker login -u 'a|b' -p x")],
      ['one with quotes escaped inside a text', command('sh -c "docker login -u \\"a&b\\" -p x"')],
      ['an administrator with a mark in quotes', command('sudo -p "a;b" -S id')],
      ['one after a quote never closed', command('docker login -u "a -p x')],
      ['arguments under another name', run({ command: 'docker', argv: ['login', '-p', 'x'] })],
      ['arguments as a list', run({ command: 'docker', arguments: ['login', '-p', 'x'] })],
      [
        'a subcommand and its flags',
        run({ command: 'docker', subcommand: 'login', flags: '-p x' }),
      ],
      ['one of another container program', command('podman login --username a -p x quay.io')],
      ['a chart registry sign-in', command('helm registry login -u a -p x host')],
      ['one with its value joined', command('docker login -u a -px')],
      ['one with the flag on the next line', command('docker login -u a \\\r\n-p x')],
      ['a certificate passphrase given to it', command('openssl rsa -in k -passin pass:x')],
      ['one for what it writes', command('openssl pkcs12 -export -passout "pass:x"')],
      ['a program and its arguments', run({ command: 'docker', args: ['login', '-p', 'x'] })],
      ['a command given as words', run({ command: ['bash', '-lc', 'docker login -p x'] })],
      ['a script under another name', run({ cmd: 'x | chpasswd' })],
      ['a line typed into a tab', run({ keys: 'docker login -p x{enter}' })],
      ['an input that is a text', run('docker login -p x')],
      ['a command another harness describes', run({ arguments: { command: 'x | chpasswd' } })],
      ['one only its title names', { title: 'docker login -p x' }],
      ['a sign-in with the long flag', command('docker login -u a --password x h')],
      ['one with the long flag and an equals', command('podman login --password=x quay.io')],
      ['a chart sign-in with the long flag', command('helm registry login --password x h')],
      ['a cloud secret being kept', command('aws configure set aws_secret_access_key x')],
      ['a cloud session token being kept', command('aws configure set aws_session_token x')],
      ['one kept for a profile', command('aws --profile p configure set aws_secret_access_key x')],
      ['one named with its profile', command('aws configure set profile.p.aws_session_token x')],
      ['one kept in a keychain', command('security add-generic-password -a me -s s -w x')],
      ['a web password given to its file', command('htpasswd -b .htpasswd me x')],
      ['one with its flags run together', command('htpasswd -cb .htpasswd me x')],
    ])('does not check %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBe('password');
    });

    it.each<[string, ReviewInput]>([
      ['a container port', command('docker run -p 80:80 image')],
      ['a sign-in that names only the user', command('docker login -u a ghcr.io')],
      ['a port after a sign-in in another command', command('docker login; docker run -p 80:80 i')],
      ['an administrator command with no such flag', command('sudo apt update -s')],
      ['a flag of another command', command('sudo true; ls -S')],
      ['shell options', command('set -x; ls')],
      ['a passphrase read from a file', command('openssl rsa -passin file:p.txt')],
      ['text a file would hold', { title: 'Write', content: ['docker login -p x'] }],
      ['arguments that are no text', run({ command: 5, args: [1] })],
      ['a sign-in with its password in a file', command('docker login -u a --password-file f')],
      ['a cloud setting that is no secret', command('aws configure set region eu-west-1')],
      ['a keychain entry being read', command('security find-generic-password -s s -w')],
      ['a web password asked for', command('htpasswd -c .htpasswd me')],
    ])('checks %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBeUndefined();
    });
  });

  describe('happy path, a harmless command that goes to the person all the same', () => {
    // Accepted on purpose: it errs towards asking.
    it.each<[string, string]>([
      ['a commit message that names a flag', 'git commit -m "take --password-stdin"'],
      ['a search for a way of keeping variables', 'grep -r SetEnvironmentVariable src'],
      ['a port given to a program named login', 'docker run -it app login -p 80'],
      ['a later flag with a capital S after an administrator', 'sudo apt update x -S'],
    ])('does not check %s', (_case, command) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), { title: 'Run', input: { command } });

      // Assert
      expect(cause).toBe('password');
    });
  });

  describe('happy path, a password that hiding alone deals with', () => {
    // On purpose: the model judges the command, with the password hidden.
    it.each(['mysql -px db', 'sshpass -p x ssh h', 'redis-cli -a x ping'])(
      'checks %s',
      (command) => {
        // Act
        const cause = unchecked.causeFor(aHarness(), { title: 'Run', input: { command } });

        // Assert
        expect(cause).toBeUndefined();
      },
    );
  });

  describe('error handling, a request longer than the reviewer is sent', () => {
    const start = 'docker login -p x ';
    const title = 'Run';
    /** The title, the command and the line breaks between them, as they are read. */
    const read = (length: number) => ({
      title,
      input: { command: `${start}${'x'.repeat(length - start.length - title.length - 3)}` },
    });

    it.each<[string, number, string | undefined]>([
      ['the longest is read', MAX_REVIEW_INPUT, 'password'],
      ['one more is not', MAX_REVIEW_INPUT + 1, undefined],
    ])('for a password: %s', (_case, length, expected) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), read(length));

      // Assert
      expect(cause).toBe(expected);
    });
  });
});
