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
import { type Done, type Launch, NodeProgramRunner } from './NodeProgramRunner';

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
