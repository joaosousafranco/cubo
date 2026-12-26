import { FakePrograms } from '../../../test/FakePrograms';
import { InstallPlans } from '../../domain/models/InstallPlans';
import { PackageIds } from '../../domain/models/PackageIds';
import { ToolCatalogue } from '../../domain/models/ToolCatalogue';
import { InstallHost } from '../../domain/ports/InstallHost';
import { PackageProbes } from '../../domain/services/package-probes/PackageProbes';
import { OsRelease } from '../os-release/OsRelease';
import { DebianInstaller } from './DebianInstaller';

const jq = new ToolCatalogue().find('jq')!;

const UBUNTU = 'ID=ubuntu\nID_LIKE=debian\n';
const ARCHIVE = 'http://archive.ubuntu.com/ubuntu';

/** `apt-cache policy jq`: the candidate and where each version is offered from. */
const policy = (
  options: { candidate?: string; sources?: readonly string[]; installed?: boolean } = {},
) => {
  const candidate = options.candidate ?? '1.7.1-3build1';
  const sources = options.sources ?? [`500 ${ARCHIVE} noble/main amd64 Packages`];
  return [
    'jq:',
    `  Installed: ${options.installed ? '1.6-2' : '(none)'}`,
    `  Candidate: ${candidate}`,
    '  Version table:',
    `     ${candidate} 500`,
    ...sources.map((source) => `        ${source}`),
    ...(options.installed ? [' *** 1.6-2 100', '        100 /var/lib/dpkg/status'] : []),
  ].join('\n');
};

/** `apt-cache policy` with no argument: the package files and what their release lines say. */
const files = (...entries: readonly [string, string, string][]) =>
  [
    'Package files:',
    ' 100 /var/lib/dpkg/status',
    '     release a=now',
    ...entries.flatMap(([source, release, origin]) => [
      ` 500 ${source} amd64 Packages`,
      `     release ${release}`,
      `     origin ${origin}`,
    ]),
    'Pinned packages:',
  ].join('\n');

const UBUNTU_RELEASE = 'v=24.04,o=Ubuntu,a=noble,n=noble,l=Ubuntu,c=main,b=amd64';
const OFFICIAL = files([`${ARCHIVE} noble/main`, UBUNTU_RELEASE, 'archive.ubuntu.com']);

class FakeHost extends InstallHost {
  constructor(
    private readonly options: {
      osRelease?: string;
      pkexec?: boolean;
      desktop?: boolean;
      mirrors?: readonly string[];
    } = {},
  ) {
    super();
  }

  hasDesktopSession() {
    return this.options.desktop ?? true;
  }

  async hasProgram(program: string) {
    return program === 'pkexec' && (this.options.pkexec ?? true);
  }

  async aptMirrorHosts() {
    return this.options.mirrors ?? [];
  }

  async osRelease() {
    return 'osRelease' in this.options ? this.options.osRelease : UBUNTU;
  }
}

const installer = (
  answers: ConstructorParameters<typeof FakePrograms>[0],
  host: ConstructorParameters<typeof FakeHost>[0] = {},
) => {
  const runner = new FakePrograms(answers);
  const ids = new PackageIds();
  return {
    installer: new DebianInstaller(
      new PackageProbes(runner, ids),
      new InstallPlans(ids),
      new FakeHost(host),
      new OsRelease(),
    ),
    runner,
  };
};

const POLICY = 'apt-cache policy jq';

describe('DebianInstaller', () => {
  it('plans apt’s install of the candidate pinned by version, from the distribution’s own archive, through the system’s dialog', async () => {
    // Arrange
    const { installer: subject, runner } = installer({
      [POLICY]: { stdout: policy() },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure).toBeUndefined();
    expect(resolved).toEqual({
      plan: {
        method: 'apt',
        program: 'apt-get',
        argv: ['install', '--yes', '--no-install-recommends', 'jq=1.7.1-3build1'],
        packageId: 'jq',
        version: '1.7.1-3build1',
        display: 'apt-get install --yes --no-install-recommends jq=1.7.1-3build1',
      },
      source: 'Ubuntu noble main',
      publisherVerified: false,
      scope: 'machine',
      elevation: 'os-prompt',
      command: 'pkexec apt-get install --yes --no-install-recommends jq=1.7.1-3build1',
      known: true,
      managerSays: { origin: 'Ubuntu noble main' },
    });
    expect(runner.runs.map((run) => [run.program, ...run.args])).toEqual([
      ['apt-cache', 'policy', 'jq'],
      ['apt-cache', 'policy'],
    ]);
  });

  it.each([
    ['there is no desktop session', { desktop: false }],
    ['pkexec is not at its fixed place', { pkexec: false }],
  ])('leaves it to the person, with the sudo command, when %s (AC-C2)', async (_name, host) => {
    // Arrange
    const { installer: subject } = installer(
      { [POLICY]: { stdout: policy() }, 'apt-cache policy': { stdout: OFFICIAL } },
      host,
    );

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.elevation).toBe('you-run-it');
    expect(resolved?.command).toBe(
      'sudo apt-get install --yes --no-install-recommends jq=1.7.1-3build1',
    );
  });

  it('accepts a candidate offered from the archive and from the security archive', async () => {
    // Arrange
    const security = 'http://security.ubuntu.com/ubuntu';
    const { installer: subject } = installer({
      [POLICY]: {
        stdout: policy({
          sources: [
            `500 ${ARCHIVE} noble-updates/main amd64 Packages`,
            `500 ${security} noble-security/main amd64 Packages`,
          ],
        }),
      },
      'apt-cache policy': {
        stdout: files(
          [
            `${ARCHIVE} noble-updates/main`,
            UBUNTU_RELEASE.replace('a=noble', 'a=noble-updates'),
            'archive.ubuntu.com',
          ],
          [
            `${security} noble-security/main`,
            UBUNTU_RELEASE.replace('a=noble', 'a=noble-security'),
            'security.ubuntu.com',
          ],
        ),
      },
    });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.source).toBe('Ubuntu noble-updates main');
  });

  it('reads a release line that has a field without a value', async () => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout: policy() },
      'apt-cache policy': {
        stdout: files([`${ARCHIVE} noble/main`, `junk,${UBUNTU_RELEASE}`, 'archive.ubuntu.com']),
      },
    });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.source).toBe('Ubuntu noble main');
  });

  it('ignores lines of the version table that name no place', async () => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout: `${policy()}\n\n  nothing else to say` },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.plan.version).toBe('1.7.1-3build1');
  });

  it('skips the installed version’s place in the dpkg status file', async () => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout: policy({ installed: true }) },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.plan.version).toBe('1.7.1-3build1');
  });

  it('accepts a mirror the system’s own sources use, when the release says the same', async () => {
    // Arrange
    const mirror = 'http://pt.archive.ubuntu.com/ubuntu';
    const { installer: subject } = installer(
      {
        [POLICY]: { stdout: policy({ sources: [`500 ${mirror} noble/main amd64 Packages`] }) },
        'apt-cache policy': {
          stdout: files([`${mirror} noble/main`, UBUNTU_RELEASE, 'pt.archive.ubuntu.com']),
        },
      },
      { mirrors: ['pt.archive.ubuntu.com'] },
    );

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.source).toBe('Ubuntu noble main');
  });

  it('plans on Debian from the archive, its updates and security.debian.org, whose label is Debian-Security', async () => {
    // Arrange
    const debian = 'http://deb.debian.org/debian';
    const security = 'http://security.debian.org/debian-security';
    const release = 'v=12,o=Debian,a=stable-security,n=bookworm-security,l=Debian-Security,c=main';
    const { installer: subject } = installer(
      {
        [POLICY]: {
          stdout: policy({
            candidate: '1.6-2.1+deb12u1',
            sources: [
              `500 ${debian} bookworm-updates/main amd64 Packages`,
              `500 ${security} bookworm-security/main amd64 Packages`,
            ],
          }),
        },
        'apt-cache policy': {
          stdout: files(
            [
              `${debian} bookworm-updates/main`,
              'v=12,o=Debian,a=stable-updates,n=bookworm-updates,l=Debian,c=main',
              'deb.debian.org',
            ],
            [`${security} bookworm-security/main`, release, 'security.debian.org'],
          ),
        },
      },
      { osRelease: 'ID=debian\n' },
    );

    // Act
    const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure).toBeUndefined();
    expect(resolved?.plan.version).toBe('1.6-2.1+deb12u1');
  });

  it('refuses a release that names no label', async () => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout: policy() },
      'apt-cache policy': {
        stdout: files([
          `${ARCHIVE} noble/main`,
          UBUNTU_RELEASE.replace(',l=Ubuntu', ''),
          'archive.ubuntu.com',
        ]),
      },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('untrusted-source');
  });

  it('refuses the Debian-Security label on Ubuntu, where only Ubuntu is the label', async () => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout: policy() },
      'apt-cache policy': {
        stdout: files([
          `${ARCHIVE} noble/main`,
          UBUNTU_RELEASE.replace('l=Ubuntu', 'l=Debian-Security'),
          'archive.ubuntu.com',
        ]),
      },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('untrusted-source');
  });

  it('plans from Debian’s archive on Debian', async () => {
    // Arrange
    const debian = 'http://deb.debian.org/debian';
    const { installer: subject } = installer(
      {
        [POLICY]: {
          stdout: policy({
            candidate: '1.6-2.1',
            sources: [`500 ${debian} bookworm/main amd64 Packages`],
          }),
        },
        'apt-cache policy': {
          stdout: files([
            `${debian} bookworm/main`,
            'v=12.5,o=Debian,a=stable,n=bookworm,l=Debian,c=main,b=amd64',
            'deb.debian.org',
          ]),
        },
      },
      { osRelease: 'ID=debian\n' },
    );

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.source).toBe('Debian stable main');
  });

  it.each([
    [
      'a PPA',
      'http://ppa.launchpadcontent.net/x/y/ubuntu noble/main',
      'v=24.04,o=LP-PPA-x-y,a=noble,n=noble,l=Y,c=main,b=amd64',
      'ppa.launchpadcontent.net',
    ],
    [
      'o=Ubuntu but another l=',
      `${ARCHIVE} noble/main`,
      'v=24.04,o=Ubuntu,a=noble,n=noble,l=Other,c=main,b=amd64',
      'archive.ubuntu.com',
    ],
    [
      'o=Ubuntu and l=Ubuntu from a site that is not the archive’s',
      'http://evil.example/ubuntu noble/main',
      UBUNTU_RELEASE,
      'evil.example',
    ],
    [
      'another o= and the right l=',
      `${ARCHIVE} noble/main`,
      'v=24.04,o=Other,a=noble,n=noble,l=Ubuntu,c=main,b=amd64',
      'archive.ubuntu.com',
    ],
  ])('refuses a candidate from %s (SR-5, SC-22)', async (_name, source, release, origin) => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout: policy({ sources: [`500 ${source} amd64 Packages`] }) },
      'apt-cache policy': { stdout: files([source, release, origin]) },
    });

    // Act
    const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved).toBeUndefined();
    expect(failure?.why).toBe('untrusted-source');
  });

  it('refuses a candidate when any one place it is offered from is not official', async () => {
    // Arrange
    const ppa = 'http://ppa.launchpadcontent.net/x/y/ubuntu';
    const { installer: subject } = installer({
      [POLICY]: {
        stdout: policy({
          sources: [
            `500 ${ARCHIVE} noble/main amd64 Packages`,
            `500 ${ppa} noble/main amd64 Packages`,
          ],
        }),
      },
      'apt-cache policy': {
        stdout: files(
          [`${ARCHIVE} noble/main`, UBUNTU_RELEASE, 'archive.ubuntu.com'],
          [
            `${ppa} noble/main`,
            'v=24.04,o=LP-PPA-x,a=noble,l=Y,c=main',
            'ppa.launchpadcontent.net',
          ],
        ),
      },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('untrusted-source');
  });

  it.each([
    ['no remote place', policy({ sources: [] })],
    ['a place that is not a URL', policy({ sources: ['500 not-a-url noble/main amd64 Packages'] })],
    [
      'a place that is a malformed URL',
      policy({ sources: ['500 http://[bad noble/main amd64 Packages'] }),
    ],
  ])('refuses a candidate with %s', async (_name, stdout) => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('untrusted-source');
  });

  it.each([
    ['a local file', '500 file:/srv/repo noble/main amd64 Packages'],
    ['a local file with no suite', '500 file:/srv/repo'],
    ['a cdrom', '500 cdrom:[Debian_12]/ bookworm/main amd64 Packages'],
    ['a place with no host', '500 file:///srv/repo noble/main amd64 Packages'],
  ])('refuses a candidate that is also offered from %s', async (_name, place) => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: {
        stdout: policy({
          sources: [`500 ${ARCHIVE} noble/main amd64 Packages`, place],
        }),
      },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('untrusted-source');
  });

  it('refuses a candidate from a place whose package file the system does not list', async () => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout: policy() },
      'apt-cache policy': { stdout: files() },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('untrusted-source');
  });

  it('lists the package ids and builds no command on a system that is not Debian or Ubuntu (AC-C3)', async () => {
    // Arrange
    const { installer: subject, runner } = installer({}, { osRelease: 'ID=fedora\n' });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('unsupported-system');
    expect(failure?.ids).toEqual({ brew: 'jq', apt: 'jq', winget: 'jqlang.jq' });
    expect(runner.runs).toEqual([]);
  });

  it('reads a system with no release file as not one it can install on', async () => {
    // Arrange
    const { installer: subject } = installer({}, { osRelease: undefined });

    // Act
    const [, failure] = await subject.resolve({ tool: 'foo', ids: { apt: 'foo-bin' } });

    // Assert
    expect(failure?.why).toBe('unsupported-system');
    expect(failure?.ids).toEqual({ apt: 'foo-bin' });
  });

  it('says the manager is missing when apt-cache is not at its fixed place (AC-C11)', async () => {
    // Arrange
    const { installer: subject } = installer({});

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('manager-missing');
  });

  it('lists near names from apt’s own search when it has no such package, for a tool not on the catalogue', async () => {
    // Arrange
    const { installer: subject } = installer({
      'apt-cache policy jqq': { stdout: '' },
      'apt-cache search --names-only jqq': {
        stdout: 'jq - Lightweight JSON processor\njqp - A JSON thing\n',
      },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jqq', ids: {} });

    // Assert
    expect(failure?.why).toBe('not-found');
    expect(failure?.nearNames).toEqual(['jq', 'jqp']);
  });

  it.each([
    ['a candidate of (none)', { stdout: 'jq:\n  Installed: (none)\n  Candidate: (none)\n' }],
    ['a failing apt-cache', { code: 100, stdout: policy() }],
  ])('says a catalogue tool is not in apt on %s', async (_name, answer) => {
    // Arrange
    const { installer: subject } = installer({ [POLICY]: answer });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('not-in-manager');
  });

  it('refuses a catalogue tool with another id than the catalogue’s', async () => {
    // Arrange
    const { installer: subject, runner } = installer({});

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: { apt: 'jq-evil' }, known: jq });

    // Assert
    expect(failure?.why).toBe('id-differs');
    expect(runner.runs).toEqual([]);
  });

  it('could not plan when the package files cannot be listed', async () => {
    // Arrange
    const { installer: subject } = installer({ [POLICY]: { stdout: policy() } });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('manager-missing');
  });

  it('refuses a candidate version that is not shaped like one', async () => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout: policy({ candidate: '1.7;reboot' }) },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('invalid');
  });
});
