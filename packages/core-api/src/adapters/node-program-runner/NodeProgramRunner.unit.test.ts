import { EventEmitter } from 'node:events';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { ProgramEnvironment } from '../../domain/models/ProgramEnvironment';
import { SystemPrograms } from '../../domain/models/SystemPrograms';
import {
  type Done,
  INSTALL_DRAIN_MS,
  INSTALL_STOP_MS,
  type InstallChild,
  type InstallLaunch,
  type Launch,
  NodeProgramRunner,
} from './NodeProgramRunner';

const LIMITS = { timeoutMs: 2000, maxBytes: 1024 };

type Env = Record<string, string | undefined>;

/** The data folder of a test: under a temporary root of its own, never the real `~/.cubo`. */
const dataUnder = (under: string) =>
  mock<OfficeDataFolder>({
    globalPath: (...segments: string[]) => join(under, 'global', ...segments),
  });

const toolFolderOf = (under: string) => join(under, 'global', 'tool-cwd');

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'cubo-data-'));
});
afterEach(async () => {
  await rm(root, { recursive: true });
});

/** A runner that starts nothing: each start is noted and answered the way the test says. */
class FakeStart extends NodeProgramRunner {
  readonly launched: Launch[] = [];
  constructor(
    protected override readonly platform: NodeJS.Platform,
    protected override readonly env: Env,
    private readonly there: readonly string[],
    private readonly answer: (done: Done) => void,
  ) {
    super(new SystemPrograms(), new ProgramEnvironment(), dataUnder(root));
  }
  protected override execute(launch: Launch, done: Done): void {
    this.launched.push(launch);
    this.answer(done);
  }
  protected override async isFile(path: string): Promise<boolean> {
    return this.there.includes(path);
  }
}

const exited =
  (stdout: string): ((done: Done) => void) =>
  (done) =>
    done(null, stdout, '');

describe('NodeProgramRunner', () => {
  describe('runTool', () => {
    it('runs the program at its full path, with its arguments, no shell and the limits, and gives what it printed', async () => {
      // Arrange
      const runner = new FakeStart('linux', { HOME: '/home/ada', PATH: '/usr/bin' }, [], (done) =>
        done(null, 'jq-1.7.1\n', 'warning'),
      );

      // Act
      const [output, failure] = await runner.runTool('/usr/bin/jq', ['--version'], LIMITS);

      // Assert
      expect(failure).toBeUndefined();
      expect(output).toEqual({ stdout: 'jq-1.7.1\n', stderr: 'warning', code: 0 });
      expect(runner.launched).toEqual([
        {
          file: '/usr/bin/jq',
          args: ['--version'],
          timeoutMs: 2000,
          maxBytes: 1024,
          env: { HOME: '/home/ada', LANG: 'C', PATH: '/usr/bin' },
          cwd: toolFolderOf(root),
        },
      ]);
    });

    it('gives a program that exits with an error as an answer, with its exit code', async () => {
      // Arrange
      const runner = new FakeStart('linux', {}, [], (done) =>
        done(Object.assign(new Error('exit 2'), { code: 2 }), 'out', 'usage: sed'),
      );

      // Act
      const [output] = await runner.runTool('/usr/bin/sed', ['--version'], LIMITS);

      // Assert
      expect(output).toEqual({ stdout: 'out', stderr: 'usage: sed', code: 2 });
    });

    it.each([
      ['killed after the time limit', { killed: true, code: null }, 'timeout'],
      ['not startable (ENOENT)', { code: 'ENOENT' }, 'could-not-start'],
      ['not startable (EINVAL, a .cmd without a shell)', { code: 'EINVAL' }, 'could-not-start'],
      ['ended by a signal', { code: null }, 'could-not-start'],
    ] as const)('fails when the program is %s', async (_why, error, reason) => {
      // Arrange
      const runner = new FakeStart('linux', {}, [], (done) =>
        done(Object.assign(new Error('boom'), error), 'partial', 'noise'),
      );

      // Act
      const [output, failure] = await runner.runTool('/usr/bin/jq', ['--version'], LIMITS);

      // Assert
      expect(output).toBeUndefined();
      expect(failure?.reason).toBe(reason);
      expect(failure?.program).toBe('/usr/bin/jq');
    });

    it.each([
      ['not marked killed', {}],
      ['also marked killed, as Node may mark the kill that ends it', { killed: true }],
    ])(
      'keeps the first bytes, not a failure or a timeout, when the output passes the cap (%s)',
      async (_why, marks) => {
        // Arrange
        const runner = new FakeStart('linux', {}, [], (done) =>
          done(
            Object.assign(new Error('maxBuffer exceeded'), {
              code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER',
              ...marks,
            }),
            'ffmpeg version 7.1',
            '',
          ),
        );

        // Act
        const [output, failure] = await runner.runTool('/usr/bin/ffmpeg', ['-version'], LIMITS);

        // Assert
        expect(failure).toBeUndefined();
        expect(output).toEqual({
          stdout: 'ffmpeg version 7.1',
          stderr: '',
          code: 0,
          truncated: true,
        });
      },
    );

    it('fails, and does not throw, when the process cannot even be set up', async () => {
      // Arrange
      const runner = new FakeStart('linux', {}, [], () => {
        throw new TypeError('The property env contains a null byte');
      });

      // Act
      const [, failure] = await runner.runTool('/usr/bin/jq', [], LIMITS);

      // Assert
      expect(failure?.reason).toBe('could-not-start');
    });
  });

  describe('the private folder on Windows', () => {
    it('does not read mode bits there: Windows folders have none, and the folder is the user’s own', async () => {
      // Arrange
      await mkdir(toolFolderOf(root), { recursive: true });
      await chmod(toolFolderOf(root), 0o777);
      const runner = new FakeStart('win32', {}, [], exited('x'));

      // Act
      const [, failure] = await runner.runTool('C:\\Tools\\jq.exe', ['--version'], LIMITS);

      // Assert
      expect(failure).toBeUndefined();
      expect(runner.launched.map(({ cwd }) => cwd)).toEqual([toolFolderOf(root)]);
    });
  });

  describe('the private folder owned by someone else', () => {
    class Stranger extends FakeStart {
      protected override readonly user = -1;
    }

    it.skipIf(process.platform === 'win32')(
      'is refused: the office starts nothing in a folder it does not own',
      async () => {
        // Arrange
        const runner = new Stranger('linux', {}, [], exited('x'));

        // Act
        const [output, failure] = await runner.runTool('/usr/bin/jq', ['--version'], LIMITS);

        // Assert
        expect(output).toBeUndefined();
        expect(failure?.reason).toBe('could-not-start');
        expect(runner.launched).toEqual([]);
      },
    );
  });

  describe('runSystem', () => {
    it('runs a system program from its fixed place with the system’s own PATH, whatever comes first on the office’s PATH', async () => {
      // Arrange
      const runner = new FakeStart(
        'linux',
        { PATH: '/home/ada/task/bin:/usr/bin', LD_PRELOAD: '/tmp/evil.so', HOME: '/home/ada' },
        ['/home/ada/task/bin/pkexec', '/usr/bin/pkexec'],
        exited('ok'),
      );

      // Act
      const [output] = await runner.runSystem('pkexec', ['true'], LIMITS);

      // Assert
      expect(output?.stdout).toBe('ok');
      expect(runner.launched).toEqual([
        {
          file: '/usr/bin/pkexec',
          args: ['true'],
          timeoutMs: 2000,
          maxBytes: 1024,
          env: {
            HOME: '/home/ada',
            LANG: 'C',
            HOMEBREW_NO_AUTO_UPDATE: '1',
            HOMEBREW_NO_INSTALL_CLEANUP: '1',
            HOMEBREW_NO_AUTOREMOVE: '1',
            HOMEBREW_NO_INSTALL_UPGRADE: '1',
            DEBIAN_FRONTEND: 'noninteractive',
            PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
          },
          cwd: toolFolderOf(root),
        },
      ]);
    });

    it('refuses a brew that is only in a task folder, and starts nothing', async () => {
      // Arrange
      const runner = new FakeStart(
        'darwin',
        { PATH: '/home/ada/task' },
        ['/home/ada/task/brew'],
        exited('x'),
      );

      // Act
      const [output, failure] = await runner.runSystem('brew', ['--version'], LIMITS);

      // Assert
      expect(output).toBeUndefined();
      expect(failure?.reason).toBe('not-allowed');
      expect(failure?.program).toBe('brew');
      expect(runner.launched).toEqual([]);
    });

    it('refuses a program that is not on the table, even one that is on the PATH', async () => {
      // Arrange
      const runner = new FakeStart('linux', { PATH: '/usr/bin' }, ['/usr/bin/curl'], exited('x'));

      // Act
      const [, failure] = await runner.runSystem('curl', ['--version'], LIMITS);

      // Assert
      expect(failure?.reason).toBe('not-allowed');
      expect(runner.launched).toEqual([]);
    });
  });

  describe('runInstall', () => {
    const CHANGE = { timeoutMs: 1000, maxBytes: 8, canStop: true };

    class FakeChild extends EventEmitter {
      readonly stdout = new EventEmitter();
      readonly stderr = new EventEmitter();
      readonly kill = vi.fn(() => true);
      constructor(readonly pid: number | undefined) {
        super();
      }
    }

    class Installing extends NodeProgramRunner {
      readonly child: FakeChild;
      readonly launched: InstallLaunch[] = [];
      readonly groupsSignalled: number[] = [];
      /** Resolves once the program was started. */
      readonly started: Promise<void>;
      private begun: () => void = () => {};

      constructor(
        protected override readonly platform: NodeJS.Platform = 'linux',
        private readonly options: {
          pid?: number | undefined;
          throws?: boolean;
          refused?: boolean;
          taskkill?: number;
        } = {},
      ) {
        super(new SystemPrograms(), new ProgramEnvironment(), dataUnder(root));
        this.child = new FakeChild('pid' in options ? options.pid : 42);
        this.started = new Promise((resolve) => {
          this.begun = resolve;
        });
      }
      protected override readonly env: Env = { HOME: '/home/ada', LD_PRELOAD: '/tmp/evil.so' };
      protected override user: number | undefined = process.getuid?.();
      /** From here the office runs as root: after its private folder was checked, which root would not own here. */
      becomeRoot(): void {
        this.user = 0;
      }
      protected override spawnInstall(launch: InstallLaunch): InstallChild {
        this.launched.push(launch);
        this.begun();
        if (this.options.throws) throw new TypeError('null byte');
        return this.child;
      }
      protected override signalGroup(pid: number): boolean {
        this.groupsSignalled.push(pid);
        return !this.options.refused;
      }
      /** `taskkill`, the one program the run itself starts through `execute`. */
      readonly ran: Launch[] = [];
      protected override execute(launch: Launch, done: Done): void {
        this.ran.push(launch);
        const code = this.options.taskkill ?? 0;
        done(code === 0 ? null : Object.assign(new Error('refused'), { code }), '', '');
      }
      protected override async isFile(path: string): Promise<boolean> {
        const places = ['/usr/bin/pkexec', '/opt/homebrew/bin/brew'];
        return places.includes(path) || path.includes('System32');
      }
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    const begin = async (runner: Installing, limits = CHANGE) => {
      const settled = vi.fn();
      const running = runner.runInstall('pkexec', ['true'], limits).then((result) => {
        settled(result);
        return result;
      });
      await runner.started;
      return { running, settled };
    };

    it('starts a system program from its fixed place with the system’s environment, and gives the end of what it printed', async () => {
      // Arrange
      const runner = new Installing();
      const { running } = await begin(runner);

      // Act
      runner.child.stdout.emit('data', Buffer.from('downloading\n'));
      runner.child.stdout.emit('data', Buffer.from('the end'));
      runner.child.stderr.emit('data', Buffer.from('warning'));
      runner.child.emit('exit', 0);
      runner.child.emit('close', 0);
      const [output, failure] = await running;

      // Assert
      expect(failure).toBeUndefined();
      expect(output).toEqual({ stdout: 'the end', stderr: 'warning', code: 0 });
      expect(runner.launched).toEqual([
        {
          file: '/usr/bin/pkexec',
          args: ['true'],
          detached: true,
          env: {
            HOME: '/home/ada',
            LANG: 'C',
            HOMEBREW_NO_AUTO_UPDATE: '1',
            HOMEBREW_NO_INSTALL_CLEANUP: '1',
            HOMEBREW_NO_AUTOREMOVE: '1',
            HOMEBREW_NO_INSTALL_UPGRADE: '1',
            DEBIAN_FRONTEND: 'noninteractive',
            PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
          },
          cwd: toolFolderOf(root),
        },
      ]);
    });

    it.each([
      ['starts after the first line break of what is left', ['key abcdef\nok'], 'ok'],
      ['reads a progress line’s return as a break', ['key abcdef\rok'], 'ok'],
      ['keeps nothing of a single line that was cut', ['key abcdefgh'], ''],
      ['keeps a stream that fits, whole', ['abc ', 'def'], 'abc def'],
    ])('of a cut stream %s', async (_name, chunks, kept) => {
      // Arrange
      const runner = new Installing();
      const { running } = await begin(runner);

      // Act
      for (const chunk of chunks) runner.child.stdout.emit('data', Buffer.from(chunk));
      runner.child.emit('exit', 0);
      runner.child.emit('close', 0);
      const [output] = await running;

      // Assert
      expect(output?.stdout).toBe(kept);
    });

    it.each([
      ['its own exit code', 100, 100],
      ['-1 when a signal ended it', null, -1],
    ])('answers with %s', async (_case, code, expected) => {
      // Arrange
      const runner = new Installing();
      const { running } = await begin(runner);

      // Act
      runner.child.emit('exit', code);
      runner.child.emit('close', code);
      const [output] = await running;

      // Assert
      expect(output?.code).toBe(expected);
    });

    it('answers a while after the program ended even if something it left behind still holds the pipes', async () => {
      // Arrange
      vi.useFakeTimers();
      const runner = new Installing();
      const { running, settled } = await begin(runner);

      // Act
      runner.child.emit('exit', 0);
      await vi.advanceTimersByTimeAsync(INSTALL_DRAIN_MS - 1);
      const before = settled.mock.calls.length;
      await vi.advanceTimersByTimeAsync(1);
      const [output] = await running;

      // Assert
      expect(before).toBe(0);
      expect(output?.code).toBe(0);
      expect(runner.groupsSignalled).toEqual([]);
    });

    it('asks the whole process group of a run it may stop to end, at the time limit and not before, and says it timed out once it has', async () => {
      // Arrange
      vi.useFakeTimers();
      const runner = new Installing();
      const { running, settled } = await begin(runner);

      // Act
      await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs - 1);
      const before = [...runner.groupsSignalled];
      await vi.advanceTimersByTimeAsync(1);
      const waiting = settled.mock.calls.length;
      runner.child.emit('exit', null);
      runner.child.emit('close', null);
      const [, failure] = await running;

      // Assert
      expect(before).toEqual([]);
      expect(waiting).toBe(0);
      expect(failure?.reason).toBe('timeout');
      expect(runner.groupsSignalled).toEqual([42]);
      expect(runner.child.kill).not.toHaveBeenCalled();
    });

    it('says a run that does not end when asked is still running', async () => {
      // Arrange
      vi.useFakeTimers();
      const runner = new Installing();
      const { running, settled } = await begin(runner);

      // Act
      await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs + INSTALL_STOP_MS - 1);
      const before = settled.mock.calls.length;
      await vi.advanceTimersByTimeAsync(1);
      const [, failure] = await running;

      // Assert
      expect(before).toBe(0);
      expect(failure?.reason).toBe('still-running');
    });

    it('says still running, never that it did not start, when the signal is refused', async () => {
      // Arrange
      vi.useFakeTimers();
      const runner = new Installing('linux', { refused: true });
      const { running } = await begin(runner);

      // Act
      await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs);
      runner.child.emit('error', new Error('kill EPERM'));
      const [, failure] = await running;

      // Assert
      expect(failure?.reason).toBe('still-running');
    });

    it('asks the program itself to end when the system gave no process id, and reads a refusal as still running', async () => {
      // Arrange
      vi.useFakeTimers();
      const runner = new Installing('linux', { pid: undefined });
      runner.child.kill.mockImplementation(() => {
        runner.child.emit('error', new Error('kill EPERM'));
        return false;
      });
      const { running } = await begin(runner);

      // Act
      await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs);
      const [, failure] = await running;

      // Assert
      expect(failure?.reason).toBe('still-running');
      expect(runner.child.kill).toHaveBeenCalledWith('SIGTERM');
    });

    it.each([
      ['timeout', 'ends it', { taskkill: 0 }],
      ['still-running', 'cannot end it', { taskkill: 1 }],
      ['still-running', 'has no process id to name', { pid: undefined }],
    ] as const)(
      'on Windows ends the whole tree with taskkill, sends no signal, and says %s when it %s',
      async (reason, _case, options) => {
        // Arrange
        vi.useFakeTimers();
        const runner = new Installing('win32', options);
        const running = runner.runInstall('reg', [], CHANGE);
        await runner.started;

        // Act
        await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs);
        const [, failure] = await running;

        // Assert
        expect(failure?.reason).toBe(reason);
        expect(runner.ran.map(({ file, args }) => [file, ...args])).toEqual(
          'pid' in options
            ? []
            : [['C:\\Windows\\System32\\taskkill.exe', '/PID', '42', '/T', '/F']],
        );
        expect(runner.child.kill).not.toHaveBeenCalled();
        expect(runner.groupsSignalled).toEqual([]);
        expect(runner.launched[0]?.detached).toBe(false);
      },
    );

    it('says still running when Windows has no taskkill at its place', async () => {
      // Arrange
      vi.useFakeTimers();
      class Bare extends Installing {
        protected override async isFile(path: string): Promise<boolean> {
          return path.endsWith('reg.exe');
        }
      }
      const runner = new Bare('win32');
      const running = runner.runInstall('reg', [], CHANGE);
      await runner.started;

      // Act
      await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs);
      const [, failure] = await running;

      // Assert
      expect(failure?.reason).toBe('still-running');
    });

    it.each([
      ['the group is already gone', 'ESRCH', true],
      ['the system refuses', 'EPERM', false],
    ])('reads a signal as sent or not when %s', async (_case, code, sent) => {
      // Arrange
      class Signalling extends NodeProgramRunner {
        send(pid: number) {
          return this.signalGroup(pid);
        }
      }
      const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
        throw Object.assign(new Error(code), { code });
      });
      const runner = new Signalling(
        new SystemPrograms(),
        new ProgramEnvironment(),
        dataUnder(root),
      );

      // Act
      const result = runner.send(42);

      // Assert
      expect(result).toBe(sent);
      expect(kill).toHaveBeenCalledWith(-42, 'SIGTERM');
      kill.mockRestore();
    });

    it('sends one SIGTERM to an elevated run’s own process on Linux at the time limit, never to its group, and says it timed out when it ends', async () => {
      // Arrange
      vi.useFakeTimers();
      const runner = new Installing();
      const { running, settled } = await begin(runner, { ...CHANGE, canStop: false });

      // Act
      await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs - 1);
      const before = runner.child.kill.mock.calls.length;
      await vi.advanceTimersByTimeAsync(1);
      const waiting = settled.mock.calls.length;
      runner.child.emit('exit', null);
      runner.child.emit('close', null);
      const [, failure] = await running;

      // Assert
      expect(before).toBe(0);
      expect(waiting).toBe(0);
      expect(failure?.reason).toBe('timeout');
      expect(runner.child.kill.mock.calls).toEqual([['SIGTERM']]);
      expect(runner.groupsSignalled).toEqual([]);
    });

    it('says an elevated run that refuses the signal is still running, and leaves it to end by itself', async () => {
      // Arrange
      vi.useFakeTimers();
      const runner = new Installing();
      // As Node does for a process that has become root's.
      runner.child.kill.mockImplementation(() => {
        runner.child.emit('error', new Error('kill EPERM'));
        return false;
      });
      const { running } = await begin(runner, { ...CHANGE, canStop: false });

      // Act
      await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs);
      const [, failure] = await running;
      runner.child.stdout.emit('data', Buffer.from('done'));
      runner.child.emit('exit', 0);
      runner.child.emit('close', 0);

      // Assert
      expect(failure?.reason).toBe('still-running');
      await expect(failure?.ended).resolves.toEqual({ stdout: 'done', stderr: '', code: 0 });
      expect(runner.child.kill.mock.calls).toEqual([['SIGTERM']]);
      expect(runner.groupsSignalled).toEqual([]);
    });

    it('says an elevated run that goes on after the signal is still running, and sends nothing more', async () => {
      // Arrange
      vi.useFakeTimers();
      const runner = new Installing();
      const { running, settled } = await begin(runner, { ...CHANGE, canStop: false });

      // Act
      await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs + INSTALL_STOP_MS - 1);
      const before = settled.mock.calls.length;
      await vi.advanceTimersByTimeAsync(1);
      const [, failure] = await running;

      // Assert
      expect(before).toBe(0);
      expect(failure?.reason).toBe('still-running');
      expect(runner.child.kill.mock.calls).toEqual([['SIGTERM']]);
      expect(runner.child.stdout.listenerCount('data')).toBe(1);
    });

    it.each([
      ['on Windows, where a UAC prompt cannot be ended so', 'win32', 'reg', false],
      ['on macOS', 'darwin', 'brew', false],
      ['when the office is root, whose signal would reach the install', 'linux', 'pkexec', true],
    ] as const)(
      'sends nothing to an elevated run %s, and says at once that it is still running',
      async (_case, platform, program, asRoot) => {
        // Arrange
        vi.useFakeTimers();
        const runner = new Installing(platform);
        const running = runner.runInstall(program, [], { ...CHANGE, canStop: false });
        await runner.started;
        if (asRoot) runner.becomeRoot();

        // Act
        await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs);
        const [, failure] = await running;

        // Assert
        expect(failure?.reason).toBe('still-running');
        expect(runner.child.kill).not.toHaveBeenCalled();
        expect(runner.groupsSignalled).toEqual([]);
        expect(runner.ran).toEqual([]);
      },
    );

    it.each([
      ['may not stop', { canStop: false }],
      ['could not end', { canStop: true }],
    ])('gives the real end of a run it %s, once the program ends', async (_case, changes) => {
      // Arrange
      vi.useFakeTimers();
      const runner = new Installing();
      const { running } = await begin(runner, { ...CHANGE, ...changes });
      await vi.advanceTimersByTimeAsync(CHANGE.timeoutMs + INSTALL_STOP_MS);
      const [, failure] = await running;

      // Act
      runner.child.stdout.emit('data', Buffer.from('done'));
      runner.child.emit('exit', 0);
      runner.child.emit('close', 0);

      // Assert
      await expect(failure?.ended).resolves.toEqual({ stdout: 'done', stderr: '', code: 0 });
    });

    it.each([
      ['reports that it did not start', {}],
      ['cannot even be set up', { throws: true }],
    ])('fails when the program %s', async (_case, options) => {
      // Arrange
      const runner = new Installing('linux', options);
      const { running } = await begin(runner);

      // Act
      if (!('throws' in options)) runner.child.emit('error', new Error('ENOENT'));
      const [, failure] = await running;

      // Assert
      expect(failure?.reason).toBe('could-not-start');
    });

    it('refuses a program that is not at its fixed place, and starts nothing', async () => {
      // Arrange
      const runner = new Installing();

      // Act
      const [, failure] = await runner.runInstall('brew', ['install'], CHANGE);

      // Assert
      expect(failure?.reason).toBe('not-allowed');
      expect(runner.launched).toEqual([]);
    });

    it('starts nothing when its folder cannot be made', async () => {
      // Arrange
      await writeFile(join(root, 'global'), 'x');
      const runner = new Installing();

      // Act
      const [, failure] = await runner.runInstall('pkexec', ['true'], CHANGE);

      // Assert
      expect(failure?.reason).toBe('could-not-start');
      expect(runner.launched).toEqual([]);
    });
  });

  describe('runInstall against a real process', () => {
    class RealInstall extends NodeProgramRunner {
      child: InstallChild | undefined;
      /** Resolves once the program was started. */
      readonly started: Promise<void>;
      private begun: () => void = () => {};
      protected override readonly env: Env = { SystemRoot: process.env.SystemRoot };

      constructor() {
        super(
          mock<SystemPrograms>({
            locate: async (program: string) =>
              program === 'taskkill'
                ? `${process.env.SystemRoot}\\System32\\taskkill.exe`
                : process.execPath,
          }),
          new ProgramEnvironment(),
          dataUnder(root),
        );
        this.started = new Promise((resolve) => {
          this.begun = resolve;
        });
      }
      protected override spawnInstall(launch: InstallLaunch): InstallChild {
        this.child = super.spawnInstall(launch);
        this.begun();
        return this.child;
      }
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it('gives the program a closed stdin and keeps its output', async () => {
      // Arrange
      const script =
        "process.stdin.on('end', () => process.stdout.write('closed')); process.stdin.resume();";

      // Act
      const [output] = await new RealInstall().runInstall('brew', ['-e', script], {
        timeoutMs: 60_000,
        maxBytes: 4096,
        canStop: true,
      });

      // Assert
      expect(output).toEqual({ stdout: 'closed', stderr: '', code: 0 });
    });

    it('ends the child of the program it stops too', async () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const runner = new RealInstall();
      // The child holds the program's output open, so the pipes close only when it is gone too.
      const script = `
        const child = require('node:child_process').spawn(
          process.execPath,
          ['-e', 'setTimeout(() => {}, 10000)'],
          { stdio: ['ignore', 'inherit', 'inherit'] },
        );
        child.on('spawn', () => process.stdout.write('ready'));
      `;
      const running = runner.runInstall('brew', ['-e', script], {
        timeoutMs: 60_000,
        maxBytes: 4096,
        canStop: true,
      });
      await runner.started;
      const ready = new Promise((resolve) => runner.child?.stdout?.on('data', resolve));
      const closed = new Promise<void>((resolve) => runner.child?.on('close', () => resolve()));
      await ready;

      // Act
      await vi.advanceTimersByTimeAsync(60_000);
      const [, failure] = await running;

      // Assert
      expect(failure?.reason).toBe('timeout');
      await expect(closed).resolves.toBeUndefined();
    });

    it('really ends a program it may stop at the time limit', async () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const runner = new RealInstall();
      const running = runner.runInstall('brew', ['-e', 'setInterval(() => {}, 1000)'], {
        timeoutMs: 60_000,
        maxBytes: 4096,
        canStop: true,
      });
      await runner.started;
      const ended = new Promise((resolve) => runner.child?.on('exit', resolve));

      // Act
      await vi.advanceTimersByTimeAsync(60_000);
      const [, failure] = await running;

      // Assert
      expect(failure?.reason).toBe('timeout');
      // Off Windows a signal ends it, with no exit code; `taskkill` gives it one.
      await expect(ended).resolves.toBe(process.platform === 'win32' ? 1 : null);
    });
  });

  describe('against a real process', () => {
    class Real extends NodeProgramRunner {
      protected override readonly env: Env = {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        CUBO_TEST_SECRET: 'must-not-arrive',
      };
      constructor(data: OfficeDataFolder = dataUnder(root)) {
        super(new SystemPrograms(), new ProgramEnvironment(), data);
      }
      look(path: string): Promise<boolean> {
        return this.isFile(path);
      }
    }
    let folder: string;
    beforeEach(async () => {
      folder = await mkdtemp(join(tmpdir(), 'cubo-runner-'));
    });
    afterEach(async () => {
      await rm(folder, { recursive: true });
    });

    it('runs node itself, with only the allowlisted environment, and gives its output and exit code', async () => {
      // Arrange
      const script =
        "process.stdout.write(JSON.stringify([process.env.CUBO_TEST_SECRET ?? 'none', process.env.LANG])); process.exit(3);";

      // Act
      const [output, failure] = await new Real().runTool(process.execPath, ['-e', script], {
        timeoutMs: 4000,
        maxBytes: 4096,
      });

      // Assert
      expect(failure).toBeUndefined();
      expect(output?.code).toBe(3);
      expect(JSON.parse(output?.stdout ?? '[]')).toEqual(['none', 'C']);
    });

    it('does not pass an argument through a command interpreter', async () => {
      // Arrange
      const script = 'process.stdout.write(process.argv[1]);';
      const hostile = '$(echo injected); `echo injected` & echo injected';

      // Act
      const [output] = await new Real().runTool(process.execPath, ['-e', script, hostile], {
        timeoutMs: 4000,
        maxBytes: 4096,
      });

      // Assert
      expect(output?.stdout).toBe(hostile);
    });

    it('keeps the first bytes of a program that prints more than allowed, and does not call it a timeout', async () => {
      // Arrange
      const script = "process.stdout.write('x'.repeat(5000));";

      // Act
      const [output, failure] = await new Real().runTool(process.execPath, ['-e', script], {
        timeoutMs: 4000,
        maxBytes: 100,
      });

      // Assert
      expect(failure).toBeUndefined();
      expect(output?.truncated).toBe(true);
      expect(output?.stdout).toBe('x'.repeat(100));
    });

    it('starts the program in the office’s private folder, not in the one the office runs from nor a shared one', async () => {
      // Arrange
      const script = 'process.stdout.write(process.cwd());';

      // Act
      const [output] = await new Real().runTool(process.execPath, ['-e', script], {
        timeoutMs: 4000,
        maxBytes: 4096,
      });

      // Assert
      expect(output?.stdout).toBe(await realpath(toolFolderOf(root)));
      expect(output?.stdout).not.toBe(await realpath(process.cwd()));
      expect(output?.stdout).not.toBe(await realpath(tmpdir()));
    });

    it.skipIf(process.platform === 'win32')(
      'makes the folder private (0700), even under a permissive umask',
      async () => {
        // Arrange
        const before = process.umask(0);

        // Act
        try {
          await new Real().runTool(process.execPath, ['-e', ''], { timeoutMs: 4000, maxBytes: 64 });
        } finally {
          process.umask(before);
        }

        // Assert
        expect((await stat(toolFolderOf(root))).mode & 0o777).toBe(0o700);
      },
    );

    it.skipIf(process.platform === 'win32')(
      'refuses a link in the folder’s place, even one to a private folder, and starts nothing',
      async () => {
        // Arrange
        const elsewhere = join(root, 'elsewhere');
        await mkdir(elsewhere, { mode: 0o700 });
        await mkdir(join(root, 'global'), { recursive: true });
        await symlink(elsewhere, toolFolderOf(root));

        // Act
        const [output, failure] = await new Real().runTool(process.execPath, ['-e', ''], {
          timeoutMs: 4000,
          maxBytes: 64,
        });

        // Assert
        expect(output).toBeUndefined();
        expect(failure?.reason).toBe('could-not-start');
      },
    );

    it.skipIf(process.platform === 'win32')(
      'refuses a folder that is already there and open to others, and starts nothing',
      async () => {
        // Arrange
        const folderOfTools = toolFolderOf(root);
        await mkdir(folderOfTools, { recursive: true });
        await chmod(folderOfTools, 0o755);

        // Act
        const [output, failure] = await new Real().runTool(process.execPath, ['-e', ''], {
          timeoutMs: 4000,
          maxBytes: 64,
        });

        // Assert
        expect(output).toBeUndefined();
        expect(failure?.reason).toBe('could-not-start');
      },
    );

    it('reuses one folder for every run of the office, so nothing piles up', async () => {
      // Arrange
      const script = 'process.stdout.write(process.cwd());';
      const limits = { timeoutMs: 4000, maxBytes: 4096 };
      const real = new Real();

      // Act
      const [first] = await real.runTool(process.execPath, ['-e', script], limits);
      const [second] = await new Real().runTool(process.execPath, ['-e', script], limits);
      const [third] = await real.runTool(process.execPath, ['-e', script], limits);

      // Assert
      expect(second?.stdout).toBe(first?.stdout);
      expect(third?.stdout).toBe(first?.stdout);
      expect(await readdir(join(root, 'global'))).toEqual(['tool-cwd']);
    });

    it('starts nothing, and does not fall back to the shared temporary folder, when its folder cannot be made', async () => {
      // Arrange
      const blocker = join(root, 'a-file');
      await writeFile(blocker, 'x');
      const real = new Real(dataUnder(blocker));

      // Act
      const [output, failure] = await real.runTool(process.execPath, ['-e', ''], {
        timeoutMs: 4000,
        maxBytes: 64,
      });

      // Assert
      expect(output).toBeUndefined();
      expect(failure?.reason).toBe('could-not-start');
    });

    it('sees only a file as a place a system program may be', async () => {
      // Arrange
      const file = join(folder, 'brew');
      await writeFile(file, 'x');
      await chmod(file, 0o755);
      const real = new Real();

      // Act
      const seen = [
        await real.look(file),
        await real.look(folder),
        await real.look(join(folder, 'missing')),
      ];

      // Assert
      expect(seen).toEqual([true, false, false]);
    });
  });
});
