import { aHarness } from '../../../test/builders';
import { Browser } from './Browser';
import type { Harness } from './Harness';
import type { ReviewInput } from './ReviewInput';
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
    ])('does not check what is typed at %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBe('password');
    });

    it.each<[string, ReviewInput]>([
      ['a shell prompt', typed('$ ', { keys: 'ls' })],
      ['a password asked for earlier', typed('Password: \nWelcome\n$ ', { keys: 'ls' })],
      ['a screen with nothing typed', typed('Password: ', {})],
    ])('checks %s', (_case, input) => {
      // Act
      const cause = unchecked.causeFor(aHarness(), input);

      // Assert
      expect(cause).toBeUndefined();
    });
  });
});
