import { PassThrough } from 'node:stream';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { ConfigService } from '@nestjs/config';

import { OFFICE_CONFIG_TOKEN } from '../../app/office-configuration.service';
import type { BrowserLauncher } from '../browser-launcher/BrowserLauncher';
import { ProcessConsoleLinkChannel } from './ProcessConsoleLinkChannel';

const URL = 'http://127.0.0.1:4517/#pair=abc';

type Heard = (message: unknown) => void;

/** The office's process as the channel sees it: a parent's channel when `ipc`, a terminal when `tty`. */
function processWith({
  ipc,
  tty,
  connected = true,
  env = {},
}: {
  ipc: boolean;
  tty: boolean;
  connected?: boolean;
  env?: Record<string, string>;
}) {
  const sent: object[] = [];
  const written: string[] = [];
  const listeners: Heard[] = [];
  const stdin = Object.assign(new PassThrough(), { isTTY: tty });
  const host = {
    ...(ipc ? { send: (message: object) => sent.push(message), connected } : {}),
    env,
    on: (_event: 'message', listener: Heard) => listeners.push(listener),
    stdin,
    stdout: { write: (text: string) => written.push(text) },
  };
  return {
    host,
    sent,
    written,
    stdin,
    hear: (message: unknown) => {
      for (const listener of listeners) listener(message);
    },
    listening: () => listeners.length,
  };
}

function channelOn(
  fake: ReturnType<typeof processWith>,
  { open = false }: { open?: boolean } = {},
) {
  const launcher = mock<BrowserLauncher>({ open: vi.fn() });
  const config = new ConfigService({ [OFFICE_CONFIG_TOKEN]: { CUBO_OPEN: open } });
  const channel = new (class extends ProcessConsoleLinkChannel {
    protected override readonly host = fake.host;
  })(config, launcher);
  return { channel, launcher };
}

describe('ProcessConsoleLinkChannel', () => {
  describe('happy path', () => {
    it('answers the desktop app’s request for the console with a link, over the same channel', () => {
      // Arrange
      const fake = processWith({ ipc: true, tty: false });
      const { channel } = channelOn(fake);
      const requests: string[] = [];
      channel.onRequest(() => requests.push('asked'));

      // Act
      fake.hear({ kind: 'open-console' });
      channel.send(URL);

      // Assert
      expect({ requests, sent: fake.sent, written: fake.written }).toEqual({
        requests: ['asked'],
        sent: [{ kind: 'console-link', url: URL }],
        written: [],
      });
    });

    it('sends nothing, and does not fall back to the terminal, once the parent closed the channel', () => {
      // Arrange
      const fake = processWith({ ipc: true, tty: true, connected: false });
      const { channel, launcher } = channelOn(fake, { open: true });

      // Act
      channel.send(URL);

      // Assert
      expect({
        sent: fake.sent,
        written: fake.written,
        opened: vi.mocked(launcher.open).mock.calls,
      }).toEqual({ sent: [], written: [], opened: [] });
    });

    it.each([
      ['another kind of message', { kind: 'something-else' }],
      ['a message with no kind', { url: URL }],
      ['a text', 'open-console'],
      ['nothing', null],
    ])('ignores %s from the channel', (_name, message) => {
      // Arrange
      const fake = processWith({ ipc: true, tty: false });
      const { channel } = channelOn(fake);
      const requests: string[] = [];
      channel.onRequest(() => requests.push('asked'));

      // Act
      fake.hear(message);

      // Assert
      expect(requests).toEqual([]);
    });

    it('does not use the keyboard when a desktop app runs the office, even from a terminal', () => {
      // Arrange
      const fake = processWith({ ipc: true, tty: true });
      const { channel } = channelOn(fake);

      // Act
      channel.onRequest(() => undefined);

      // Assert
      expect({ keyboard: channel.keyboard, written: fake.written }).toEqual({
        keyboard: false,
        written: [],
      });
    });

    it('asks for a link at each Enter in the terminal, and prints it', async () => {
      // Arrange
      const fake = processWith({ ipc: false, tty: true });
      const { channel, launcher } = channelOn(fake);
      const requests: string[] = [];
      channel.onRequest(() => requests.push('asked'));

      // Act
      fake.stdin.write('\n');
      fake.stdin.write('\n');
      await vi.waitFor(() => expect(requests).toHaveLength(2), { timeout: 4_500, interval: 10 });
      channel.send(URL);

      // Assert
      expect({
        keyboard: channel.keyboard,
        written: fake.written,
        sent: fake.sent,
        opened: vi.mocked(launcher.open).mock.calls,
      }).toEqual({
        keyboard: true,
        written: [`Cubo console link: ${URL}\n`],
        sent: [],
        opened: [],
      });
    });

    it('opens the browser on the link it prints when the office was asked to open it', () => {
      // Arrange
      const fake = processWith({ ipc: false, tty: true });
      const { channel, launcher } = channelOn(fake, { open: true });

      // Act
      channel.send(URL);

      // Assert
      expect(vi.mocked(launcher.open).mock.calls).toEqual([[URL]]);
    });

    it.each([
      ['marked', { CUBO_OFFICE_TERMINAL: '1' }, false, false],
      ['unmarked', {}, true, true],
      ['marked with nothing', { CUBO_OFFICE_TERMINAL: '' }, true, true],
    ])('in a terminal that is %s: Enter is %s and links are %s', (_name, env, keyboard, shows) => {
      // Arrange
      const fake = processWith({ ipc: false, tty: true, env });
      const { channel } = channelOn(fake);

      // Act
      channel.onRequest(() => undefined);
      fake.stdin.write('\n');

      // Assert
      expect({
        keyboard: channel.keyboard,
        showsLinks: channel.showsLinks,
        written: fake.written,
      }).toEqual({ keyboard, showsLinks: shows, written: [] });
    });

    it('still answers the desktop app over its channel when the office runs in a marked terminal', () => {
      // Arrange
      const fake = processWith({ ipc: true, tty: true, env: { CUBO_OFFICE_TERMINAL: '1' } });
      const { channel } = channelOn(fake);
      const requests: string[] = [];
      channel.onRequest(() => requests.push('asked'));

      // Act
      fake.hear({ kind: 'open-console' });
      channel.send(URL);

      // Assert
      expect({
        requests,
        sent: fake.sent,
        written: fake.written,
        shows: channel.showsLinks,
      }).toEqual({
        requests: ['asked'],
        sent: [{ kind: 'console-link', url: URL }],
        written: [],
        shows: true,
      });
    });

    it('listens to nothing with no desktop app and no terminal', () => {
      // Arrange
      const fake = processWith({ ipc: false, tty: false });
      const { channel } = channelOn(fake);

      // Act
      channel.onRequest(() => undefined);
      fake.stdin.write('\n');

      // Assert
      expect({ keyboard: channel.keyboard, listening: fake.listening() }).toEqual({
        keyboard: false,
        listening: 0,
      });
    });
  });
});
