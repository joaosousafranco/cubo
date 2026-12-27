import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type Answer, FakePrograms } from '../../../test/FakePrograms';
import type { ProgramRunner } from '../../domain/ports/ProgramRunner';
import { LinuxToolFinder } from './LinuxToolFinder';
import { MacToolFinder } from './MacToolFinder';
import type { Probe } from './PathToolFinder';
import { WindowsToolFinder } from './WindowsToolFinder';

type Env = Record<string, string | undefined>;

/** The files a fake finder sees: a path maps to what looking at it finds, and any other path is absent. */
class FakeFiles {
  readonly probed: string[] = [];
  constructor(
    private readonly files: Record<string, Probe>,
    private readonly caseless = false,
  ) {}

  look(path: string): Probe {
    this.probed.push(path);
    const key = Object.keys(this.files).find((each) =>
      this.caseless ? each.toLowerCase() === path.toLowerCase() : each === path,
    );
    return (key && this.files[key]) || 'absent';
  }
}

class FakeLinux extends LinuxToolFinder {
  constructor(
    protected override readonly env: Env,
    private readonly fake: FakeFiles,
  ) {
    super();
  }
  protected override async probe(path: string): Promise<Probe> {
    return this.fake.look(path);
  }
}

class FakeMac extends MacToolFinder {
  constructor(
    protected override readonly env: Env,
    private readonly fake: FakeFiles,
  ) {
    super();
  }
  protected override async probe(path: string): Promise<Probe> {
    return this.fake.look(path);
  }
}

class FakeWindows extends WindowsToolFinder {
  constructor(
    protected override readonly env: Env,
    private readonly fake: FakeFiles,
    runner: ProgramRunner = new FakePrograms({}),
  ) {
    super(runner);
  }
  protected override async probe(path: string): Promise<Probe> {
    return this.fake.look(path);
  }
}

/** `reg query <key> /v Path`, as Windows prints it. */
const registry = (value: string, type = 'REG_EXPAND_SZ') => ({
  stdout: `\r\nHKEY\\Environment\r\n    Path    ${type}    ${value}\r\n\r\n`,
});
const MACHINE_PATH =
  'reg query HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment /v Path';
const USER_PATH = 'reg query HKCU\\Environment /v Path';

const linux = (env: Env, files: Record<string, Probe>) => {
  const fake = new FakeFiles(files);
  return { finder: new FakeLinux(env, fake), probed: fake.probed };
};
const mac = (env: Env, files: Record<string, Probe>) => {
  const fake = new FakeFiles(files);
  return { finder: new FakeMac(env, fake), probed: fake.probed };
};
const windows = (env: Env, files: Record<string, Probe>) => {
  const fake = new FakeFiles(files, true);
  return { finder: new FakeWindows(env, fake), probed: fake.probed };
};

describe('PathToolFinder', () => {
  describe('on Linux', () => {
    it('finds node and jq on a fake PATH and says pandoc is missing', async () => {
      // Arrange
      const { finder } = linux(
        { PATH: '/usr/bin:/home/ada/bin' },
        { '/usr/bin/node': 'file', '/home/ada/bin/jq': 'file' },
      );

      // Act
      const found = await finder.find(['node', 'jq', 'pandoc']);

      // Assert
      expect([...found]).toEqual([
        ['node', 'found'],
        ['jq', 'found'],
        ['pandoc', 'missing'],
      ]);
    });

    it('takes the first place on the PATH that holds the command', async () => {
      // Arrange
      const { finder, probed } = linux(
        { PATH: '/first:/second' },
        { '/first/jq': 'file', '/second/jq': 'file' },
      );

      // Act
      const path = await finder.locate('jq');

      // Assert
      expect(path).toBe('/first/jq');
      expect(probed).toEqual(['/first/jq']);
    });

    it('still finds the others when one entry of the PATH cannot be read, and says so for a command it hid', async () => {
      // Arrange
      const { finder } = linux(
        { PATH: '/locked:/usr/bin' },
        { '/locked/pandoc': 'unreadable', '/locked/jq': 'unreadable', '/usr/bin/jq': 'file' },
      );

      // Act
      const found = await finder.find(['jq', 'pandoc']);

      // Assert
      expect([...found]).toEqual([
        ['jq', 'found'],
        ['pandoc', 'unreadable'],
      ]);
    });

    it('also looks where a tray app started from the desktop has no PATH for: /usr/local/bin and Homebrew’s Linux folder', async () => {
      // Arrange
      const { finder } = linux(
        { PATH: '/usr/bin' },
        { '/home/linuxbrew/.linuxbrew/bin/jq': 'file', '/usr/local/bin/yq': 'file' },
      );

      // Act
      const found = await finder.find(['jq', 'yq']);

      // Assert
      expect([...found]).toEqual([
        ['jq', 'found'],
        ['yq', 'found'],
      ]);
    });

    it('does not look twice in a folder the PATH names twice', async () => {
      // Arrange
      const { finder, probed } = linux({ PATH: '/usr/local/bin:/usr/local/bin' }, {});

      // Act
      await finder.find(['jq']);

      // Assert
      expect(probed.filter((path) => path === '/usr/local/bin/jq')).toHaveLength(1);
    });

    it('ignores a relative or empty entry: it would be the folder the office was started in', async () => {
      // Arrange
      const { finder, probed } = linux(
        { PATH: ':.:node_modules/.bin:/usr/bin' },
        { 'node_modules/.bin/jq': 'file', jq: 'file', '/usr/bin/jq': 'file' },
      );

      // Act
      const path = await finder.locate('jq');

      // Assert
      expect(path).toBe('/usr/bin/jq');
      expect(probed).toEqual(['/usr/bin/jq']);
    });

    it('says a command is missing when there is no PATH and nothing in the usual places', async () => {
      // Arrange
      const { finder } = linux({}, {});

      // Act
      const found = await finder.find(['jq']);
      const path = await finder.locate('jq');

      // Assert
      expect([...found]).toEqual([['jq', 'missing']]);
      expect(path).toBeUndefined();
    });
  });

  describe('on macOS', () => {
    it('also looks in /opt/homebrew/bin, where Homebrew puts what it installs on Apple silicon', async () => {
      // Arrange
      const { finder } = mac({ PATH: '/usr/bin:/bin' }, { '/opt/homebrew/bin/jq': 'file' });

      // Act
      const path = await finder.locate('jq');

      // Assert
      expect(path).toBe('/opt/homebrew/bin/jq');
    });
  });

  describe('on Windows', () => {
    it('finds jq.exe on a PATH with PATHEXT=.EXE;.CMD, whatever the case of the variables', async () => {
      // Arrange
      const { finder, probed } = windows(
        { Path: 'C:\\Tools;C:\\Windows', PathExt: '.EXE;.CMD' },
        { 'C:\\Tools\\jq.exe': 'file' },
      );

      // Act
      const found = await finder.find(['jq', 'pandoc']);

      // Assert
      expect([...found]).toEqual([
        ['jq', 'found'],
        ['pandoc', 'missing'],
      ]);
      expect(probed).toContain('C:\\Tools\\jq.EXE');
      expect(probed).not.toContain('C:\\Tools\\jq.bat');
    });

    it('reports a .vbs or .js in PATHEXT as missing: a script the system opens is not a tool', async () => {
      // Arrange
      const { finder, probed } = windows(
        { PATH: 'C:\\Tools', PATHEXT: '.VBS;.JS;.CMD;.BAT;.exe;.COM' },
        {
          'C:\\Tools\\jq.vbs': 'file',
          'C:\\Tools\\yq.js': 'file',
          'C:\\Tools\\pandoc.exe': 'file',
        },
      );

      // Act
      const found = await finder.find(['jq', 'yq', 'pandoc']);

      // Assert
      expect([...found]).toEqual([
        ['jq', 'missing'],
        ['yq', 'missing'],
        ['pandoc', 'found'],
      ]);
      expect(probed.some((each) => /\.(vbs|js)$/i.test(each))).toBe(false);
    });

    it.each([
      ['npm', 'C:\\Program Files\\nodejs\\npm.CMD'],
      ['legacy', 'C:\\Program Files\\nodejs\\legacy.BAT'],
    ])('finds %s as a .cmd or .bat script, though it is never run', async (command, path) => {
      // Arrange
      const { finder } = windows(
        { PATH: 'C:\\Program Files\\nodejs', PATHEXT: '.COM;.EXE;.BAT;.CMD' },
        { [path]: 'file' },
      );

      // Act
      const found = await finder.locate(command);

      // Assert
      expect(found).toBe(path);
    });

    it('tries the command as written only when it already ends in one of the extensions', async () => {
      // Arrange
      const { finder, probed } = windows(
        { PATH: 'C:\\Tools', PATHEXT: '.EXE;.CMD' },
        { 'C:\\Tools\\pwsh.exe': 'file' },
      );

      // Act
      const path = await finder.locate('pwsh.exe');
      await finder.locate('jq');

      // Assert
      expect(path).toBe('C:\\Tools\\pwsh.exe');
      expect(probed).not.toContain('C:\\Tools\\jq');
    });

    it('uses the usual extensions when PATHEXT is not set, and ignores a relative or empty entry', async () => {
      // Arrange
      const { finder, probed } = windows(
        { PATH: '.;C:\\Tools;' },
        { 'C:\\Tools\\git.EXE': 'file' },
      );

      // Act
      const path = await finder.locate('git');

      // Assert
      expect(path).toBe('C:\\Tools\\git.EXE');
      expect(probed.every((each) => each.startsWith('C:\\Tools\\'))).toBe(true);
    });

    it('says a command is missing when PATH is not set, and ignores a PATHEXT with nothing in it', async () => {
      // Arrange
      const { finder, probed } = windows({ PATHEXT: ';;' }, {});

      // Act
      const found = await finder.find(['jq']);

      // Assert
      expect([...found]).toEqual([['jq', 'missing']]);
      expect(probed).toEqual([]);
    });
  });

  describe('reading the PATH again after an install', () => {
    const windowsWith = (
      answers: ConstructorParameters<typeof FakePrograms>[0],
      files: Record<string, Probe>,
    ) => {
      const runner = new FakePrograms(answers);
      const env = { Path: 'C:\\old', SystemRoot: 'C:\\Windows', LocalAppData: 'C:\\Users\\ada\\L' };
      return { finder: new FakeWindows(env, new FakeFiles(files, true), runner), runner };
    };

    it('finds on Windows what an installer added to the machine’s or the user’s PATH in the registry', async () => {
      // Arrange
      const { finder } = windowsWith(
        {
          [MACHINE_PATH]: registry('%SystemRoot%\\system32;C:\\Program Files\\jq'),
          [USER_PATH]: registry('%LOCALAPPDATA%\\Links;%NOT_SET%\\bin', 'REG_SZ'),
        },
        {
          'C:\\Program Files\\jq\\jq.exe': 'file',
          'C:\\Users\\ada\\L\\Links\\yq.exe': 'file',
        },
      );
      const before = await finder.find(['jq', 'yq']);

      // Act
      await finder.refresh();
      const after = await finder.find(['jq', 'yq']);

      // Assert
      expect([...before.values()]).toEqual(['missing', 'missing']);
      expect([...after.values()]).toEqual(['found', 'found']);
      expect(await finder.locate('jq')).toBe('C:\\Program Files\\jq\\jq.EXE');
    });

    it('keeps looking where it did when the registry cannot be asked or says nothing', async () => {
      // Arrange
      const { finder, runner } = windowsWith(
        { [USER_PATH]: { code: 1, stderr: 'ERROR: The system was unable to find' } },
        { 'C:\\old\\jq.exe': 'file' },
      );

      // Act
      await finder.refresh();
      const found = await finder.find(['jq']);

      // Assert
      expect(found.get('jq')).toBe('found');
      expect(runner.runs.map((run) => run.program)).toEqual(['reg', 'reg']);
      expect(runner.changes).toEqual([]);
    });

    /** The question in UTF-8, for a value `reg` printed in the console's code page. */
    const utf8 = (hive: string) =>
      `powershell -NoProfile -NonInteractive -Command [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; (Get-Item -LiteralPath 'Registry::${hive}').GetValue('Path', '', 'DoNotExpandEnvironmentNames')`;
    const UNREADABLE = registry('C:\\Users\\Jo\uFFFDo\\bin');

    it('asks again in UTF-8 for a PATH with letters reg could not print', async () => {
      // Arrange
      const { finder } = windowsWith(
        {
          [MACHINE_PATH]: registry('C:\\Program Files\\jq'),
          [USER_PATH]: UNREADABLE,
          [utf8('HKEY_CURRENT_USER\\Environment')]: {
            stdout: '%LOCALAPPDATA%\\Links;C:\\Users\\João\\bin\r\n',
          },
        },
        { 'C:\\Users\\João\\bin\\jq.exe': 'file', 'C:\\Users\\ada\\L\\Links\\yq.exe': 'file' },
      );

      // Act
      await finder.refresh();
      const found = await finder.find(['jq', 'yq']);

      // Assert
      expect([...found.values()]).toEqual(['found', 'found']);
    });

    it.each([
      ['cannot be asked', 'missing'],
      ['fails', { code: 1 }],
      ['prints nothing', { stdout: '\r\n' }],
    ] as const)('keeps the folders reg could print when PowerShell %s', async (_case, answer) => {
      // Arrange
      const { finder } = windowsWith(
        {
          [USER_PATH]: registry('C:\\Jo\uFFFDo;C:\\plain'),
          [utf8('HKEY_CURRENT_USER\\Environment')]: answer,
        },
        { 'C:\\plain\\jq.exe': 'file' },
      );

      // Act
      await finder.refresh();
      const found = await finder.find(['jq']);

      // Assert
      expect(found.get('jq')).toBe('found');
    });

    it('keeps the folders read earlier when a later read is garbled and PowerShell fails', async () => {
      // Arrange
      const asked = utf8('HKEY_CURRENT_USER\\Environment');
      const answers: Record<string, Answer> = {
        [USER_PATH]: UNREADABLE,
        [asked]: { stdout: 'C:\\Users\\João\\bin\r\n' },
      };
      const { finder } = windowsWith(answers, {
        'C:\\Users\\João\\bin\\jq.exe': 'file',
        'C:\\new\\yq.exe': 'file',
      });
      await finder.refresh();
      answers[USER_PATH] = registry('C:\\Users\\Jo\uFFFDo\\bin;C:\\new');
      answers[asked] = 'timeout';

      // Act
      await finder.refresh();
      const found = await finder.find(['jq', 'yq']);

      // Assert
      expect([...found.values()]).toEqual(['found', 'found']);
    });

    it('asks again in UTF-8 when reg printed a ? for a letter its code page lacks', async () => {
      // Arrange
      const { finder } = windowsWith(
        {
          [USER_PATH]: registry('C:\\Users\\?\\bin'),
          [utf8('HKEY_CURRENT_USER\\Environment')]: { stdout: 'C:\\Users\\Ω\\bin\r\n' },
        },
        { 'C:\\Users\\Ω\\bin\\jq.exe': 'file' },
      );

      // Act
      await finder.refresh();
      const found = await finder.find(['jq']);

      // Assert
      expect(found.get('jq')).toBe('found');
    });

    it('keeps what it read earlier of a key that reg then fails to read', async () => {
      // Arrange
      const answers: Record<string, Answer> = {
        [MACHINE_PATH]: registry('C:\\machine'),
        [USER_PATH]: registry('C:\\user'),
      };
      const { finder } = windowsWith(answers, {
        'C:\\machine\\jq.exe': 'file',
        'C:\\user\\yq.exe': 'file',
      });
      await finder.refresh();
      answers[MACHINE_PATH] = 'timeout';
      answers[USER_PATH] = { code: 1 };

      // Act
      await finder.refresh();
      const found = await finder.find(['jq', 'yq']);

      // Assert
      expect([...found.values()]).toEqual(['found', 'found']);
    });

    it('reads nothing again on Linux and macOS, whose package managers install into folders it looks in', async () => {
      // Arrange
      const { finder, probed } = linux({ PATH: '/usr/bin' }, {});

      // Act
      await finder.refresh();

      // Assert
      expect(probed).toEqual([]);
    });
  });

  describe('looking at a real folder', () => {
    class Looking extends LinuxToolFinder {
      look(path: string): Promise<Probe> {
        return this.probe(path);
      }
      classify(error: unknown): Probe {
        return this.unseen(error);
      }
    }
    const looking = new Looking();
    let folder: string;

    beforeEach(async () => {
      folder = await mkdtemp(join(tmpdir(), 'cubo-finder-'));
    });
    afterEach(async () => {
      await rm(folder, { recursive: true });
    });

    it('sees a file it may run, and a folder or a missing path as nothing', async () => {
      // Arrange
      const tool = join(folder, 'jq');
      await writeFile(tool, '#!/bin/sh\n');
      await chmod(tool, 0o755);
      await mkdir(join(folder, 'folder'));

      // Act
      const seen = [
        await looking.look(tool),
        await looking.look(join(folder, 'folder')),
        await looking.look(join(folder, 'missing')),
        await looking.look(join(tool, 'under-a-file')),
      ];

      // Assert
      expect(seen).toEqual(['file', 'absent', 'absent', 'absent']);
    });

    it.skipIf(process.platform === 'win32')('sees a file nobody may run as nothing', async () => {
      // Arrange
      const plain = join(folder, 'notes.txt');
      await writeFile(plain, 'text');
      await chmod(plain, 0o644);

      // Act
      const seen = await looking.look(plain);

      // Assert
      expect(seen).toBe('absent');
    });

    it('calls a path unreadable when the reason is anything but "not there"', () => {
      // Act
      const seen = [
        looking.classify(Object.assign(new Error('no'), { code: 'EACCES' })),
        looking.classify(Object.assign(new Error('loop'), { code: 'ELOOP' })),
        looking.classify(Object.assign(new Error('gone'), { code: 'ENOENT' })),
        looking.classify(Object.assign(new Error('file'), { code: 'ENOTDIR' })),
        looking.classify(new Error('no code')),
        looking.classify('not an error'),
      ];

      // Assert
      expect(seen).toEqual([
        'unreadable',
        'unreadable',
        'absent',
        'absent',
        'unreadable',
        'unreadable',
      ]);
    });
  });
});
