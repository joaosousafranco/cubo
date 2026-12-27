import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ProgramEnvironmentVariables } from '../../domain/models/ProgramEnvironment';
import { SystemPrograms } from '../../domain/models/SystemPrograms';
import { MAX_READ_BYTES, NodeInstallHost } from './NodeInstallHost';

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

    it('reads the indented continuation lines of URIs, with a comment between them left out', async () => {
      // Arrange
      const built = await system();
      await built.write(
        'sources.list.d/ubuntu.sources',
        [
          'Types: deb',
          'URIs: http://one.example/ubuntu',
          '  http://two.example/ubuntu',
          '\t# http://commented.example/ubuntu',
          ' http://three.example/ubuntu  http://four.example/ubuntu',
          'Suites: noble',
          ' http://not-a-uri-field.example/ubuntu',
          '',
        ].join('\n'),
      );

      // Act
      const hosts = await built.host().aptMirrorHosts();

      // Assert
      expect(hosts).toEqual(['one.example', 'two.example', 'three.example', 'four.example']);
    });

    it.each([
      ['no', 'Enabled: no'],
      ['false, in any case', 'enabled: FALSE'],
      ['0', 'Enabled: 0'],
      ['off, in any case', 'Enabled: Off'],
      ['disable', 'Enabled: disable'],
    ])('leaves out a stanza that is off: Enabled %s', async (_name, line) => {
      // Arrange
      const built = await system();
      await built.write(
        'sources.list.d/debian.sources',
        [
          'Types: deb',
          'URIs: http://on.example/debian',
          'Suites: bookworm',
          '',
          'Types: deb',
          'URIs: http://off.example/debian',
          '  http://also-off.example/debian',
          line,
          '',
          '',
          'Types: deb',
          'Enabled: yes',
          'URIs: http://yes.example/debian',
          '',
        ].join('\r\n'),
      );

      // Act
      const hosts = await built.host().aptMirrorHosts();

      // Assert
      expect(hosts).toEqual(['on.example', 'yes.example']);
    });

    it('counts a line added by hand to sources.list itself as a mirror: it is the administrator’s own choice', async () => {
      // Arrange
      const built = await system();
      await built.write('sources.list', 'deb http://added-by-hand.example/ubuntu noble main\n');

      // Act
      const hosts = await built.host().aptMirrorHosts();

      // Assert
      expect(hosts).toEqual(['added-by-hand.example']);
    });

    it('reads at most 1 MB of a file, and only whole lines of it', async () => {
      // Arrange
      const built = await system();
      const first = 'deb http://first.example/ubuntu noble main\n';
      const straddling = 'deb http://straddling.example/ubuntu noble main\n';
      const filler = `#${'x'.repeat(MAX_READ_BYTES - first.length - 20)}\n`;
      await built.write(
        'sources.list',
        `${first}${filler}${straddling}deb http://late.example/u n m\n`,
      );

      // Act
      const hosts = await built.host().aptMirrorHosts();

      // Assert
      expect(hosts).toEqual(['first.example']);
    });

    it('reads a file that is exactly 1 MB whole', async () => {
      // Arrange
      const built = await system();
      const line = 'deb http://exact.example/ubuntu noble main\n';
      await built.write('sources.list', `${line}${'#'.repeat(MAX_READ_BYTES - line.length - 1)}\n`);

      // Act
      const hosts = await built.host().aptMirrorHosts();

      // Assert
      expect(hosts).toEqual(['exact.example']);
    });

    it('gives no mirrors for a path that is a folder', async () => {
      // Arrange
      const built = await system();
      await mkdir(join(built.apt, 'sources.list'));

      // Act
      const hosts = await built.host().aptMirrorHosts();

      // Assert
      expect(hosts).toEqual([]);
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
