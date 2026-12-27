import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ProgramEnvironmentVariables } from '../../domain/models/ProgramEnvironment';
import { SystemPrograms } from '../../domain/models/SystemPrograms';
import { NodeInstallHost } from './NodeInstallHost';

/** A host over folders the test made, with the platform and environment it says. */
class RootedHost extends NodeInstallHost {
  protected override readonly platform: NodeJS.Platform;
  protected override readonly env: ProgramEnvironmentVariables;
  protected override readonly aptFolder: string;
  protected override readonly osReleaseFiles: readonly string[];

  constructor(
    folders: { apt: string; release: readonly string[] },
    platform: NodeJS.Platform = 'linux',
    env: ProgramEnvironmentVariables = {},
    programs: SystemPrograms = new SystemPrograms(),
  ) {
    super(programs);
    this.platform = platform;
    this.env = env;
    this.aptFolder = folders.apt;
    this.osReleaseFiles = folders.release;
  }
}

async function system() {
  const base = await mkdtemp(join(tmpdir(), 'cubo-host-'));
  const apt = join(base, 'apt');
  await mkdir(join(apt, 'sources.list.d'), { recursive: true });
  return {
    base,
    apt,
    write: (relative: string, text: string) => writeFile(join(apt, relative), text),
    host: (
      release: readonly string[] = [],
      platform?: NodeJS.Platform,
      env?: ProgramEnvironmentVariables,
      programs?: SystemPrograms,
    ) => new RootedHost({ apt, release }, platform, env, programs),
  };
}

describe('NodeInstallHost', () => {
  describe('aptMirrorHosts', () => {
    it('reads the mirrors of sources.list, ubuntu.sources and debian.sources, in both formats', async () => {
      // Arrange
      const built = await system();
      await built.write(
        'sources.list',
        [
          '# deb http://commented.example/ubuntu noble main',
          'deb [arch=amd64 signed-by=/k.gpg] http://mirror.example.net/ubuntu noble main',
          'deb-src http://src.example/ubuntu noble main',
          'deb https://Other.Example/debian bookworm main',
          'deb cdrom:[Ubuntu 24.04]/ noble main',
          'deb not a url',
          '',
        ].join('\n'),
      );
      await built.write(
        'sources.list.d/ubuntu.sources',
        'Types: deb\nURIs: http://archive.ubuntu.com/ubuntu http://pt.archive.ubuntu.com/ubuntu\nSuites: noble\n',
      );
      await built.write(
        'sources.list.d/debian.sources',
        'Types: deb\nuris: https://deb.debian.org/debian\nURIs: file:///srv/local\n',
      );

      // Act
      const hosts = await built.host().aptMirrorHosts();

      // Assert
      expect(hosts).toEqual([
        'mirror.example.net',
        'other.example',
        'archive.ubuntu.com',
        'pt.archive.ubuntu.com',
        'deb.debian.org',
      ]);
    });

    it('never reads what else sits in sources.list.d: a repository added there is not a trusted mirror', async () => {
      // Arrange
      const built = await system();
      await built.write('sources.list', 'deb http://mirror.example.net/ubuntu noble main\n');
      await built.write('sources.list.d/evil.list', 'deb http://evil.example/ubuntu noble main\n');
      await built.write(
        'sources.list.d/evil.sources',
        'Types: deb\nURIs: http://evil.example/ppa\nSuites: noble\n',
      );
      await built.write(
        'sources.list.d/ppa-owner.list',
        'deb http://ppa.launchpadcontent.net/x/y/ubuntu noble main\n',
      );
      await built.write(
        'sources.list.d/ubuntu.sources',
        'URIs: http://archive.ubuntu.com/ubuntu\n',
      );

      // Act
      const hosts = await built.host().aptMirrorHosts();

      // Assert
      expect(hosts).toEqual(['mirror.example.net', 'archive.ubuntu.com']);
      expect(hosts.some((host) => /evil|launchpad/.test(host))).toBe(false);
    });

    it('gives no mirrors when the files are not there', async () => {
      // Arrange
      const built = await system();

      // Act
      const hosts = await built.host().aptMirrorHosts();

      // Assert
      expect(hosts).toEqual([]);
    });
  });

  describe('osRelease', () => {
    it('reads the first release file that is there', async () => {
      // Arrange
      const built = await system();
      await writeFile(join(built.base, 'usr-os-release'), 'ID=debian\n');

      // Act
      const text = await built
        .host([join(built.base, 'missing'), join(built.base, 'usr-os-release')])
        .osRelease();

      // Assert
      expect(text).toBe('ID=debian\n');
    });

    it('gives nothing when no release file is there', async () => {
      // Arrange
      const built = await system();

      // Act
      const text = await built.host([join(built.base, 'missing')]).osRelease();

      // Assert
      expect(text).toBeUndefined();
    });
  });

  describe('hasDesktopSession', () => {
    it.each([
      [{ DISPLAY: ':0' }, true],
      [{ WAYLAND_DISPLAY: 'wayland-0' }, true],
      [{ DISPLAY: '' }, false],
      [{}, false],
    ])('is %j: %s', async (env, expected) => {
      // Arrange
      const built = await system();

      // Act
      const session = built.host([], 'linux', env).hasDesktopSession();

      // Assert
      expect(session).toBe(expected);
    });
  });

  describe('hasProgram', () => {
    it('is true when the program is a file at a place of the table, and false for a folder, a missing file and a program not on the table', async () => {
      // Arrange
      const built = await system();
      await writeFile(join(built.base, 'tool'), '');
      await mkdir(join(built.base, 'folder'));
      const places: Record<string, string[]> = {
        tool: [join(built.base, 'missing'), join(built.base, 'tool')],
        folder: [join(built.base, 'folder')],
        gone: [join(built.base, 'missing')],
      };
      class Table extends SystemPrograms {
        override places(program: string): readonly string[] {
          return places[program] ?? [];
        }
      }
      const host = built.host([], 'linux', {}, new Table());

      // Act
      const found = [
        await host.hasProgram('tool'),
        await host.hasProgram('folder'),
        await host.hasProgram('gone'),
        await host.hasProgram('sh'),
      ];

      // Assert
      expect(found).toEqual([true, false, false, false]);
    });
  });
});
