import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
const STARTS_WITHIN_MS = 30_000;

/** Prints the Electron marker as the terminal's shell sees it; the echoed command itself never matches `<>` or `<1>`. */
const PRINT_MARKER =
  process.platform === 'win32'
    ? 'echo "CUBO_MARK<$env:ELECTRON_RUN_AS_NODE>"\r'
    : 'echo "CUBO_MARK<$ELECTRON_RUN_AS_NODE>"\r';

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
    });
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

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return typeof address === 'object' && address ? address.port : 0;
}

describe('DesktopShell with the office server run by Electron as Node', () => {
  let home = '';
  let port = 0;
  let server: RecordedServer;
  let blocker: Server | undefined;

  beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'cubo-desktop-home-'));
    port = await freePort();
    server = new RecordedServer(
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
  });

  afterEach(async () => {
    // A clean stop also closes the office's terminals; a kill is the fallback.
    server.stop();
    const killLater = setTimeout(() => server.kill(), 10_000);
    await vi.waitFor(() => expect(server.exitCode).not.toBeUndefined(), {
      timeout: STARTS_WITHIN_MS,
    });
    clearTimeout(killLater);
    await new Promise<void>((resolve) => (blocker ? blocker.close(() => resolve()) : resolve()));
    blocker = undefined;
    await rm(home, { recursive: true, force: true });
  });

  function startShell() {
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

  async function command(url: URL, name: string, body: object): Promise<string> {
    const response = await fetch(new URL(`/api/commands/${name}`, url), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${url.searchParams.get('token')}`,
      },
      body: JSON.stringify(body),
    });
    return commandResult.parse(await response.json()).value.id;
  }

  it('opens the running office, with its token, in the browser once', async () => {
    // Act
    const { opened } = startShell();
    await vi.waitFor(() => expect(opened).toHaveLength(1), { timeout: STARTS_WITHIN_MS });
    const url = new URL(opened[0] ?? '');
    const snapshot = await fetch(
      new URL(`/api/snapshot?token=${url.searchParams.get('token')}`, url),
    );

    // Assert
    expect({
      origin: url.origin,
      hasToken: Boolean(url.searchParams.get('token')),
      status: snapshot.status,
    }).toEqual({
      origin: `http://127.0.0.1:${port}`,
      hasToken: true,
      status: 200,
    });
  }, 40_000);

  it('opens the office again from the tray menu', async () => {
    // Arrange
    const { opened, click } = startShell();
    await vi.waitFor(() => expect(opened).toHaveLength(1), { timeout: STARTS_WITHIN_MS });

    // Act
    click('Open Cubo');

    // Assert
    expect(opened).toEqual([opened[0], opened[0]]);
  }, 40_000);

  it('stops the server cleanly and quits on Quit, after which the office no longer answers', async () => {
    // Arrange
    const { app, opened, errors, click } = startShell();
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
      exitCode: server.exitCode,
      saidStopping: server.said.includes('Stopping Cubo…'),
      errors,
      answered,
    }).toEqual({ exitCode: 0, saidStopping: true, errors: [], answered: false });
  }, 40_000);

  it('ends the server at once, without waiting to end it by force, on Quit while it is still starting', async () => {
    // Arrange
    const { app, opened, errors, click } = startShell();

    // Act
    click('Quit');
    await vi.waitFor(() => expect(app.quits).toBe(1), { timeout: STARTS_WITHIN_MS });

    // Assert
    expect({ exitCode: server.exitCode, opened, errors }).toEqual({
      exitCode: 0,
      opened: [],
      errors: [],
    });
  }, 40_000);

  it("shows the server's message and quits when the port is already taken", async () => {
    // Arrange
    const taken = createServer();
    blocker = taken;
    await new Promise<void>((resolve) => taken.listen(port, '127.0.0.1', resolve));

    // Act
    const { app, opened, errors } = startShell();
    await vi.waitFor(() => expect(app.quits).toBe(1), { timeout: STARTS_WITHIN_MS });

    // Assert
    expect({ opened, errors, exitCode: server.exitCode }).toEqual({
      opened: [],
      errors: [
        {
          title: 'Cubo could not start',
          message: expect.stringContaining(`Cubo could not listen on 127.0.0.1:${port}`),
        },
      ],
      exitCode: 1,
    });
  }, 40_000);

  it("keeps Electron's run-as-Node marker out of the office's terminals", async () => {
    // Arrange
    const project = join(home, 'project');
    await mkdir(project);
    const { opened } = startShell();
    await vi.waitFor(() => expect(opened).toHaveLength(1), { timeout: STARTS_WITHIN_MS });
    const url = new URL(opened[0] ?? '');
    const floorId = await command(url, 'floors.open', { path: project });
    const tabId = await command(url, 'terminals.open', { floorId });
    const printed = async () => {
      const response = await fetch(new URL(`/api/terminals/${tabId}/history`, url), {
        headers: { authorization: `Bearer ${url.searchParams.get('token')}` },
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
        authorization: `Bearer ${url.searchParams.get('token')}`,
      },
      body: JSON.stringify({ tabId, data: PRINT_MARKER }),
    });
    await vi.waitFor(async () => expect(await printed()).toMatch(/CUBO_MARK<1?>/), {
      timeout: STARTS_WITHIN_MS,
    });

    // Assert
    expect((await printed()).match(/CUBO_MARK<1?>/)?.[0]).toBe('CUBO_MARK<>');
  }, 60_000);
});
