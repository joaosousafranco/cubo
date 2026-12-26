import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { test as baseTest } from 'vitest';
import { z } from 'zod';

import { ChildServerProcess } from './adapters/child-server-process/ChildServerProcess';
import type { AppLifecycle } from './domain/ports/AppLifecycle';
import type { ServerListener, ServerProcess } from './domain/ports/ServerProcess';
import type { TrayItem } from './domain/ports/TrayIcon';
import { DesktopShell } from './domain/services/desktop-shell/DesktopShell';
import { TrayLanguage } from './domain/services/tray-language/TrayLanguage';

/**
 * The desktop app's own logic and its real child process, around the office's real server run by Electron as Node,
 * the way the packaged app runs it. Only what Electron draws (tray, browser, dialog, app lifecycle) is faked.
 */

const ELECTRON = z.string().parse(createRequire(import.meta.url)('electron'));
const SERVER_MAIN = join(import.meta.dirname, '../../core-api/dist/src/main.js');
// Inside the 5 s a test runs in (test/test.setup.ts); a server that takes longer to start is a failure, not a wait
const STARTS_WITHIN_MS = 4_500;
const KILLS_AFTER_MS = 3_000;

/** Prints the Electron marker as the terminal's shell sees it; the echoed command itself never matches `<>` or `<1>`. */
const PRINT_MARKER =
  process.platform === 'win32'
    ? 'echo "CUBO_MARK<$env:ELECTRON_RUN_AS_NODE>"\r'
    : 'echo "CUBO_MARK<$ELECTRON_RUN_AS_NODE>"\r';

const paired = z.object({ token: z.string(), key: z.string() });
const commandResult = z.object({ ok: z.literal(true), value: z.object({ id: z.string() }) });
const history = z.object({ text: z.string() });

/** The real server process, with what it said and how it ended kept for the test to read. */
class RecordedServer implements ServerProcess {
  readonly said: string[] = [];
  exitCode: number | null | undefined;

  constructor(private readonly real: ServerProcess) {}

  start(listener: ServerListener): void {
    this.real.start({
      output: (line) => {
        this.said.push(line);
        listener.output(line);
      },
      error: (line) => {
        this.said.push(line);
        listener.error(line);
      },
      exited: (code) => {
        this.exitCode = code;
        listener.exited(code);
      },
      consoleLink: (url) => listener.consoleLink(url),
    });
  }

  requestConsoleLink(): void {
    this.real.requestConsoleLink();
  }

  stop(): void {
    this.real.stop();
  }

  kill(): void {
    this.real.kill();
  }
}

class FakeApp implements AppLifecycle {
  quits = 0;
  claimSingleInstance(): boolean {
    return true;
  }
  onSecondInstance(): void {}
  quit(): void {
    this.quits += 1;
  }
}

const handedOut = new Set<number>();

/**
 * A port nobody listens on and no other test of this file was given: tests run side by side, and a port a probe has
 * closed could be handed to the next probe before its server has taken it.
 */
async function freePort(): Promise<number> {
  for (;;) {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const address = probe.address();
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const port = typeof address === 'object' && address ? address.port : 0;
    if (!handedOut.has(port)) {
      handedOut.add(port);
      return port;
    }
  }
}

/** What a test runs against: its own home, port and server process, so the tests of this file run side by side. */
type Office = {
  home: string;
  port: number;
  server: RecordedServer;
  /** Takes the port, so the server finds it in use. */
  occupyPort(): Promise<void>;
};

const test = baseTest.extend<{ office: Office }>({
  // biome-ignore lint/correctness/noEmptyPattern: Vitest reads the fixtures a test uses from this destructuring
  office: async ({}, use) => {
    const home = await mkdtemp(join(tmpdir(), 'cubo-desktop-home-'));
    const port = await freePort();
    const server = new RecordedServer(
      new ChildServerProcess({
        command: ELECTRON,
        args: [SERVER_MAIN, '--no-open'],
        env: {
          ...process.env,
          CUBO_HOME: home,
          CUBO_PORT: String(port),
          ...(process.platform === 'win32' ? {} : { SHELL: '/bin/sh' }),
          ELECTRON_RUN_AS_NODE: '1',
        },
        cwd: home,
      }),
    );
    let blocker: Server | undefined;

    await use({
      home,
      port,
      server,
      occupyPort: async () => {
        const taken = createServer();
        blocker = taken;
        await new Promise<void>((resolve) => taken.listen(port, '127.0.0.1', resolve));
      },
    });

    // A clean stop also closes the office's terminals; a kill is the fallback.
    server.stop();
    const killLater = setTimeout(() => server.kill(), KILLS_AFTER_MS);
    await vi.waitFor(() => expect(server.exitCode).not.toBeUndefined(), {
      timeout: STARTS_WITHIN_MS,
    });
    clearTimeout(killLater);
    await new Promise<void>((resolve) => (blocker ? blocker.close(() => resolve()) : resolve()));
    await rm(home, { recursive: true, force: true });
  },
});

function startShell(server: RecordedServer) {
  const app = new FakeApp();
  const opened: string[] = [];
  const errors: { title: string; message: string }[] = [];
  const menus: (readonly TrayItem[])[] = [];
  new DesktopShell({
    server,
    app,
    tray: { show: (_tooltip, items) => void menus.push(items) },
    browser: { open: (url) => void opened.push(url) },
    dialog: { error: (title, message) => void errors.push({ title, message }) },
    labels: new TrayLanguage().labelsFor('en-GB'),
    after: (ms, action) => {
      const timer = setTimeout(action, ms);
      return () => clearTimeout(timer);
    },
  }).start();
  const click = (label: string) => menus[0]?.find((item) => item.label === label)?.action();
  return { app, opened, errors, click };
}

/** What the console does with the link it was opened with: swaps its one-time code for the office's token and a key. */
async function pairWith(url: URL): Promise<{ token: string; key: string }> {
  const code = url.hash.replace(/^#pair=/, '');
  const response = await fetch(new URL('/api/pair', url), {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: url.origin },
    body: JSON.stringify({ code }),
  });
  return paired.parse(await response.json());
}

async function command(url: URL, token: string, name: string, body: object): Promise<string> {
  const response = await fetch(new URL(`/api/commands/${name}`, url), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  return commandResult.parse(await response.json()).value.id;
}

// Each test starts a server of its own on a port of its own, so they run side by side: a start takes
// a second, and one after another they were most of the package's run.
describe.concurrent('DesktopShell with the office server run by Electron as Node', () => {
  test('opens the running office, with a one-time code and no token, in the browser once', async ({
    office,
  }) => {
    // Act
    const { opened } = startShell(office.server);
    await vi.waitFor(() => expect(opened).toHaveLength(1), { timeout: STARTS_WITHIN_MS });
    const url = new URL(opened[0] ?? '');
    const { token } = await pairWith(url);
    const snapshot = await fetch(new URL('/api/snapshot', url), {
      headers: { authorization: `Bearer ${token}` },
    });
    const again = await fetch(new URL('/api/pair', url), {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: url.origin },
      body: JSON.stringify({ code: url.hash.replace(/^#pair=/, '') }),
    });

    // Assert
    expect({
      origin: url.origin,
      tokenInLink: opened[0]?.includes(token),
      status: snapshot.status,
      codeUsedAgain: again.status,
    }).toEqual({
      origin: `http://127.0.0.1:${office.port}`,
      tokenInLink: false,
      status: 200,
      codeUsedAgain: 401,
    });
  });

  test('opens a link the office makes when the tray menu asks for one', async ({ office }) => {
    // Arrange
    const { opened, click } = startShell(office.server);
    await vi.waitFor(() => expect(opened).toHaveLength(1), { timeout: STARTS_WITHIN_MS });

    // Act
    click('Open Cubo');
    await vi.waitFor(() => expect(opened).toHaveLength(2), { timeout: STARTS_WITHIN_MS });

    // Assert
    expect(new URL(opened[1] ?? '').origin).toBe(`http://127.0.0.1:${office.port}`);
  });

  test('stops the server cleanly and quits on Quit, after which the office no longer answers', async ({
    office,
  }) => {
    // Arrange
    const { app, opened, errors, click } = startShell(office.server);
    await vi.waitFor(() => expect(opened).toHaveLength(1), { timeout: STARTS_WITHIN_MS });

    // Act
    click('Quit');
    await vi.waitFor(() => expect(app.quits).toBe(1), { timeout: STARTS_WITHIN_MS });
    const answered = await fetch(opened[0] ?? '').then(
      () => true,
      () => false,
    );

    // Assert
    expect({
      exitCode: office.server.exitCode,
      saidStopping: office.server.said.includes('Stopping Cubo…'),
      errors,
      answered,
    }).toEqual({ exitCode: 0, saidStopping: true, errors: [], answered: false });
  });

  test('ends the server at once, without waiting to end it by force, on Quit while it is still starting', async ({
    office,
  }) => {
    // Arrange
    const { app, opened, errors, click } = startShell(office.server);

    // Act
    click('Quit');
    await vi.waitFor(() => expect(app.quits).toBe(1), { timeout: STARTS_WITHIN_MS });

    // Assert
    expect({ exitCode: office.server.exitCode, opened, errors }).toEqual({
      exitCode: 0,
      opened: [],
      errors: [],
    });
  });

  test("shows the server's message and quits when the port is already taken", async ({
    office,
  }) => {
    // Arrange
    await office.occupyPort();

    // Act
    const { app, opened, errors } = startShell(office.server);
    await vi.waitFor(() => expect(app.quits).toBe(1), { timeout: STARTS_WITHIN_MS });

    // Assert
    expect({ opened, errors, exitCode: office.server.exitCode }).toEqual({
      opened: [],
      errors: [
        {
          title: 'Cubo could not start',
          message: expect.stringContaining(`Cubo could not listen on 127.0.0.1:${office.port}`),
        },
      ],
      exitCode: 1,
    });
  });

  test("keeps Electron's run-as-Node marker out of the office's terminals", async ({ office }) => {
    // Arrange
    const project = join(office.home, 'project');
    await mkdir(project);
    const { opened } = startShell(office.server);
    await vi.waitFor(() => expect(opened).toHaveLength(1), { timeout: STARTS_WITHIN_MS });
    const url = new URL(opened[0] ?? '');
    const { token, key } = await pairWith(url);
    const floorId = await command(url, token, 'floors.open', { path: project });
    const tabId = await command(url, token, 'terminals.open', { floorId });
    const printed = async () => {
      const response = await fetch(new URL(`/api/terminals/${tabId}/history`, url), {
        headers: { authorization: `Bearer ${token}` },
      });
      return history.parse(await response.json()).text;
    };
    await vi.waitFor(async () => expect((await printed()).length).toBeGreaterThan(0), {
      timeout: STARTS_WITHIN_MS,
    });

    // Act
    await fetch(new URL('/api/commands/terminals.write', url), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        // Typing into a terminal needs the paired console, which this test is.
        'cubo-console-key': key,
        origin: url.origin,
      },
      body: JSON.stringify({ tabId, data: PRINT_MARKER }),
    });
    await vi.waitFor(async () => expect(await printed()).toMatch(/CUBO_MARK<1?>/), {
      timeout: STARTS_WITHIN_MS,
    });

    // Assert
    expect((await printed()).match(/CUBO_MARK<1?>/)?.[0]).toBe('CUBO_MARK<>');
  });
});
