import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ServerListener } from '../../domain/ports/ServerProcess';
import { ChildServerProcess } from './ChildServerProcess';

/** The process's line reading, reachable from the test. */
class ReadingProcess extends ChildServerProcess {
  lines(...args: Parameters<ChildServerProcess['readLines']>): void {
    this.readLines(...args);
  }
}

/** A process that counts the outputs it has read to the end. */
class CountingProcess extends ChildServerProcess {
  outputsRead = 0;

  protected override readLines(
    ...[stream, heard, done]: Parameters<ChildServerProcess['readLines']>
  ): void {
    super.readLines(stream, heard, () => {
      this.outputsRead += 1;
      done();
    });
  }
}

/** A stand-in for the office's server: says where it runs, complains once, and stops when its app lets go of it. */
const STUB_SERVER = `
process.stdout.write('Cubo is running at http://127.0.0.1:4517/?token=t\\nsecond line\\n');
process.stderr.write('a warning\\n');
process.stdout.write('marker=' + (process.env.CUBO_STUB_MARK ?? '') + '\\n');
process.on('message', (message) => {
  if (message?.kind !== 'open-console') return;
  process.send('a text');
  process.send({ kind: 'something-else' });
  process.send({ kind: 'console-link', url: 7 });
  process.send({ kind: 'console-link', url: 'http://127.0.0.1:4517/?fresh=' + (process.env.CUBO_STUB_MARK ?? '') });
});
process.on('disconnect', () => { process.stdout.write('stopping\\n'); process.exit(0); });
if (process.argv.includes('--ignore-stop')) process.removeAllListeners('disconnect');
setInterval(() => {}, 1000);
`;

/** A server that leaves a process of its own behind, holding its outputs open, and exits. */
const LEAVES_A_CHILD = `
const { spawn } = require('node:child_process');
const left = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', 'inherit', 'inherit'] });
process.stdout.write('left=' + left.pid + '\\n', () => process.exit(3));
`;

function listen() {
  const heard: string[] = [];
  const complaints: string[] = [];
  const links: string[] = [];
  let resolveExit: (code: number | null) => void = () => undefined;
  const exit = new Promise<number | null>((resolve) => {
    resolveExit = resolve;
  });
  const listener: ServerListener = {
    output: (line) => void heard.push(line),
    error: (line) => void complaints.push(line),
    exited: (code) => resolveExit(code),
    consoleLink: (url) => void links.push(url),
  };
  return { heard, complaints, links, exit, listener };
}

/** Waits until the check holds; fails the test, instead of hanging it, when it does not hold within the time given. */
const until = async (check: () => boolean, timeoutMs = 5_000): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`It did not happen within ${timeoutMs} ms.`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

describe('ChildServerProcess', () => {
  let dir = '';
  let script = '';
  let leaver = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cubo-desktop-'));
    script = join(dir, 'server.cjs');
    writeFileSync(script, STUB_SERVER);
    leaver = join(dir, 'leaver.cjs');
    writeFileSync(leaver, LEAVES_A_CHILD);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('passes on what the server says, line by line, with the environment it was given', async () => {
    // Arrange
    const server = new ChildServerProcess({
      command: process.execPath,
      args: [script],
      env: { ...process.env, CUBO_STUB_MARK: 'desktop' },
      cwd: dir,
    });
    const { heard, complaints, exit, listener } = listen();

    // Act
    server.start(listener);
    await until(() => heard.length >= 3 && complaints.length >= 1);
    server.stop();
    const code = await exit;

    // Assert
    expect({ heard, complaints, code }).toEqual({
      heard: [
        'Cubo is running at http://127.0.0.1:4517/?token=t',
        'second line',
        'marker=desktop',
        'stopping',
      ],
      complaints: ['a warning'],
      code: 0,
    });
  });

  it('asks the server for a console link over the channel between the two, and hears the link it answers with', async () => {
    // Arrange
    const server = new ChildServerProcess({
      command: process.execPath,
      args: [script],
      env: { ...process.env, CUBO_STUB_MARK: 'tray' },
      cwd: dir,
    });
    const { heard, links, exit, listener } = listen();
    server.start(listener);
    await until(() => heard.length >= 3);

    // Act
    server.requestConsoleLink();
    await until(() => links.length >= 1);
    server.stop();
    await exit;

    // Assert
    expect(links).toEqual(['http://127.0.0.1:4517/?fresh=tray']);
  });

  it('ends a server that does not stop when asked', async () => {
    // Arrange
    const server = new ChildServerProcess({
      command: process.execPath,
      args: [script, '--ignore-stop'],
      env: process.env,
      cwd: dir,
    });
    const { heard, exit, listener } = listen();
    server.start(listener);
    await until(() => heard.length >= 3);

    // Act
    server.stop();
    server.stop();
    server.kill();
    const code = await exit;

    // Assert
    expect({ code, stopped: heard.includes('stopping') }).toEqual({ code: null, stopped: false });
  });

  it('reports its exit soon after, even when a process it left behind still holds its outputs, and only once', async () => {
    // Arrange
    const server = new CountingProcess(
      { command: process.execPath, args: [leaver], env: process.env, cwd: dir },
      50,
    );
    const { heard, exit, listener } = listen();
    const exited = vi.spyOn(listener, 'exited');

    // Act
    server.start(listener);
    const code = await exit;
    await until(() => heard.length >= 1);
    const left = Number(heard[0]?.replace('left=', ''));
    const readBeforeKill = server.outputsRead;
    process.kill(left, 'SIGKILL');
    // The outputs close once the process left behind is gone: wait for them, so their late end is part of the test.
    await until(() => server.outputsRead === 2);

    // Assert
    expect({ code, left: left > 0, readBeforeKill, reports: exited.mock.calls }).toEqual({
      code: 3,
      left: true,
      readBeforeKill: 0,
      reports: [[3]],
    });
  });

  it('reports a server that cannot be started at all', async () => {
    // Arrange
    const server = new ChildServerProcess({
      command: join(dir, 'missing'),
      args: [],
      env: process.env,
      cwd: dir,
    });
    const { complaints, exit, listener } = listen();

    // Act
    server.start(listener);
    const code = await exit;

    // Assert
    expect({ code, complaint: complaints.some((line) => line.includes('ENOENT')) }).toEqual({
      code: null,
      complaint: true,
    });
  });

  it('does nothing when asked to stop or end before it starts', () => {
    // Arrange
    const server = new ChildServerProcess({
      command: process.execPath,
      args: [script],
      env: process.env,
      cwd: dir,
    });

    // Act
    const act = () => {
      server.requestConsoleLink();
      server.stop();
      server.kill();
    };

    // Assert
    expect(act).not.toThrow();
  });

  it('has read all of an output that does not exist', () => {
    // Arrange
    const heard: string[] = [];
    let done = false;

    // Act
    new ReadingProcess({ command: '', args: [], env: {}, cwd: '' }).lines(
      null,
      (line) => void heard.push(line),
      () => {
        done = true;
      },
    );

    // Assert
    expect({ heard, done }).toEqual({ heard: [], done: true });
  });
});
