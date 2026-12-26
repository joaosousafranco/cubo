import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { TerminalFailure } from '../../domain/models/TerminalFailure';
import { NodePseudoTerminals, type Pty, type PtyOptions } from './NodePseudoTerminals';

class RecordingPty {
  readonly sizes: [number, number][] = [];
  kills = 0;

  write(): void {}

  resize(cols: number, rows: number): void {
    this.sizes.push([cols, rows]);
  }

  kill(): void {
    this.kills += 1;
  }

  onData(): void {}

  onExit(): void {}
}

type Row = [string, string[], Record<string, string>, string];

/** Pseudo-terminals on a system of the test's choosing: its platform, environment, files and start. */
class TerminalsOn extends NodePseudoTerminals {
  protected override readonly platform: NodeJS.Platform;
  protected override readonly environment: Readonly<Record<string, string | undefined>>;

  constructor(
    platform: NodeJS.Platform,
    environment: Readonly<Record<string, string | undefined>>,
    private readonly present: (path: string) => boolean = () => false,
    private readonly start: (file: string, args: string[], options: PtyOptions) => Pty = () =>
      new RecordingPty(),
  ) {
    super();
    this.platform = platform;
    this.environment = environment;
  }

  protected override spawnPty(file: string, args: string[], options: PtyOptions): Pty {
    return this.start(file, args, options);
  }

  protected override exists(path: string): boolean {
    return this.present(path);
  }
}

describe('NodePseudoTerminals', () => {
  describe('shellFor', () => {
    const PATH = ['/a', '/b'].join(delimiter);

    it.each<Row>([
      [
        'the newer PowerShell',
        [join('/b', 'pwsh.exe'), join('/a', 'powershell.exe')],
        { PATH },
        join('/b', 'pwsh.exe'),
      ],
      [
        'Windows PowerShell',
        [join('/a', 'powershell.exe')],
        { Path: PATH },
        join('/a', 'powershell.exe'),
      ],
      ['the command prompt it names', [], { PATH, COMSPEC: 'C:\\cmd.exe' }, 'C:\\cmd.exe'],
      ['the command prompt', [], {}, 'cmd.exe'],
    ])('runs %s on Windows', (_name, present, env, shell) => {
      // Act
      const found = new TerminalsOn('win32', env, (path) => present.includes(path)).shell();

      // Assert
      expect(found).toBe(shell);
    });

    it.each<Row>([
      ['the user shell', ['/bin/zsh', '/bin/bash'], { SHELL: '/bin/zsh' }, '/bin/zsh'],
      ['bash when the user shell is gone', ['/bin/bash'], { SHELL: '/bin/zsh' }, '/bin/bash'],
      ['sh without bash', ['/bin/sh'], {}, '/bin/sh'],
      ['sh at worst', [], {}, '/bin/sh'],
    ])('runs %s elsewhere', (_name, present, env, shell) => {
      // Act
      const found = new TerminalsOn('linux', env, (path) => present.includes(path)).shell();

      // Assert
      expect(found).toBe(shell);
    });
  });

  it('starts the shell saying it speaks colour', () => {
    // Act
    const env = new TerminalsOn('linux', {
      HOME: '/home/me',
      GONE: undefined,
      TERM: 'dumb',
    }).shellEnvironment();

    // Assert
    expect(env).toEqual({
      HOME: '/home/me',
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      CUBO_OFFICE_TERMINAL: '1',
    });
  });

  it('runs a real shell in the folder and hears it end', async () => {
    // Arrange
    const folder = realpathSync(mkdtempSync(join(tmpdir(), 'xpo-pty-')));
    const ptys = new NodePseudoTerminals();
    const [pty, failure] = ptys.spawn({ cwd: folder, cols: 80, rows: 24 });
    let output = '';
    const ended = new Promise<number | undefined>((resolve) =>
      pty ? pty.onExit(resolve) : resolve(undefined),
    );
    pty?.onData((data) => {
      output += data;
    });

    // Act
    pty?.resize(100, 30);
    pty?.write(process.platform === 'win32' ? 'cd\r\nexit 4\r\n' : 'pwd; exit 4\r');
    const exitCode = await ended;
    pty?.resize(10, 10);
    pty?.kill();
    rmSync(folder, { recursive: true, force: true });

    // Assert
    expect([failure?.message, exitCode, output.includes(folder)]).toEqual([undefined, 4, true]);
  });

  it.each([
    ['as it is on Linux and macOS', 'linux' as const, {}, ['npm', ['test']]],
    [
      'through the command prompt on Windows',
      'win32' as const,
      { COMSPEC: 'C:\\cmd.exe' },
      ['C:\\cmd.exe', ['/d', '/s', '/c', 'npm', 'test']],
    ],
    [
      'through cmd.exe when Windows names no prompt',
      'win32' as const,
      {},
      ['cmd.exe', ['/d', '/s', '/c', 'npm', 'test']],
    ],
  ])('starts a command %s', (_, platform, env, expected) => {
    // Act
    const line = new TerminalsOn(platform, env).commandLine({ file: 'npm', args: ['test'] });

    // Assert
    expect(line).toEqual(expected);
  });

  it('runs a real command with more environment and hears its exit code', async () => {
    // Arrange
    const ptys = new NodePseudoTerminals();
    const script = 'process.stdout.write(process.env.XPO_WORD); process.exit(3)';
    const [pty, failure] = ptys.spawn({
      cwd: tmpdir(),
      cols: 80,
      rows: 24,
      command: { file: process.execPath, args: ['-e', script], env: { XPO_WORD: 'hello' } },
    });
    let output = '';
    pty?.onData((data) => {
      output += data;
    });

    // Act
    const exitCode = await new Promise<number | undefined>((resolve) =>
      pty ? pty.onExit(resolve) : resolve(undefined),
    );

    // Assert
    expect([failure?.message, exitCode, output.includes('hello')]).toEqual([undefined, 3, true]);
  });

  it('keeps sizes above zero and kills the shell', () => {
    // Arrange
    const pty = new RecordingPty();
    const ptys = new TerminalsOn(
      'linux',
      { SHELL: '/bin/sh' },
      () => true,
      () => pty,
    );
    const [shell] = ptys.spawn({ cwd: '/work', cols: 0, rows: 5 });

    // Act
    shell?.resize(0, 0);
    shell?.kill();

    // Assert
    expect([pty.sizes, pty.kills]).toEqual([[[1, 1]], 1]);
  });

  it('says why a shell would not start', () => {
    // Arrange
    const ptys = new TerminalsOn('linux', {}, undefined, () => {
      throw new Error('no such folder');
    });

    // Act
    const [, failure] = ptys.spawn({ cwd: '/nowhere', cols: 80, rows: 24 });

    // Assert
    expect(failure).toEqual(new TerminalFailure('no such folder'));
  });

  it('says so when the start fails without an error', () => {
    // Arrange
    const ptys = new TerminalsOn('linux', {}, undefined, () => {
      throw 'odd';
    });

    // Act
    const [, failure] = ptys.spawn({ cwd: '/nowhere', cols: 80, rows: 24 });

    // Assert
    expect(failure).toEqual(new TerminalFailure('odd'));
  });
});
