import { FakePrograms } from '../../../test/FakePrograms';
import { InstallPlans } from '../../domain/models/InstallPlans';
import { PackageIds } from '../../domain/models/PackageIds';
import type { ResolvedInstall } from '../../domain/models/ResolvedInstall';
import { ToolCatalogue } from '../../domain/models/ToolCatalogue';
import { InstallHost } from '../../domain/ports/InstallHost';
import { PackageInstalls } from '../../domain/services/package-installs/PackageInstalls';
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
  const runner = new FakePrograms({
    [PKACTION]: polkit('auth_admin'),
    [ACTIONS]: actions('/usr/bin/other'),
    ...answers,
  });
  const ids = new PackageIds();
  return {
    installer: new DebianInstaller(
      new PackageProbes(runner, ids),
      new InstallPlans(ids),
      new FakeHost(host),
      new OsRelease(),
      new PackageInstalls(runner),
    ),
    runner,
  };
};

const POLICY = 'apt-cache policy jq';
const PKACTION = 'pkaction --action-id org.freedesktop.policykit.exec --verbose';
const APT_ARGS =
  'install --yes --no-install-recommends --no-remove --no-upgrade -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold jq=1.7.1-3build1';
const INSTALL = `pkexec --disable-internal-agent /usr/bin/apt-get ${APT_ARGS}`;
/** dpkg's status and version in one question; `\\n` is dpkg-query's own, so each architecture has its line. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: dpkg-query's own field syntax
const STATUS = 'dpkg-query -W -f=${db:Status-Status} ${Version}\\n jq';

/** What `pkaction --verbose` prints of an action, with what the distribution asks of each kind of session. */
const polkit = (active: string, any = 'auth_admin', inactive = 'auth_admin') => ({
  stdout: `org.freedesktop.policykit.exec:\n  description:       Run a program as another user\n  implicit any:      ${any}\n  implicit inactive: ${inactive}\n  implicit active:   ${active}\n`,
});

/** `pkaction --verbose` of every action: an annotation names the program an action of its own is for. */
const actions = (path: string) => ({
  stdout: `${polkit('auth_admin').stdout}\norg.example.run:\n  implicit active:   yes\n  annotation:       org.freedesktop.policykit.exec.path -> ${path}\n`,
});

const ACTIONS = 'pkaction --verbose';
const SIMULATE = `apt-get --simulate ${APT_ARGS}`;

const NEWER = 'Ubuntu:24.04/noble [amd64]';

/** What `apt-get --simulate` prints: its summary, then what it would unpack. */
const simulation = (
  lines: readonly string[] = [`Inst jq (1.7.1-3build1 ${NEWER})`],
  summary = `0 upgraded, ${lines.filter((line) => line.startsWith('Inst')).length} newly installed, 0 to remove and 3 not upgraded.`,
) => ({
  stdout: ['NOTE: This is only a simulation!', summary, ...lines, 'Conf jq'].join('\n'),
});

/** `apt-cache policy` of one more package, offered at a version from one place. */
const dependency = (name: string, version: string, place = `500 ${ARCHIVE} noble/main`) =>
  [
    `${name}:`,
    '  Installed: (none)',
    `  Candidate: ${version}`,
    '  Version table:',
    `     ${version} 500`,
    `        ${place} amd64 Packages`,
  ].join('\n');

/** The plan the person approved, as `resolve` made it. */
const approved = (changes: Partial<ResolvedInstall> = {}): ResolvedInstall => {
  const [plan] = new InstallPlans(new PackageIds()).build({
    method: 'apt',
    packageId: 'jq',
    version: '1.7.1-3build1',
  });
  return {
    plan: plan!,
    source: 'Ubuntu noble main',
    publisherVerified: false,
    scope: 'machine',
    elevation: 'os-prompt',
    command: `/usr/bin/${INSTALL}`,
    known: true,
    managerSays: {},
    ...changes,
  };
};

const OFFICIAL_ANSWERS = () => ({
  [POLICY]: { stdout: policy() },
  'apt-cache policy': { stdout: OFFICIAL },
  [SIMULATE]: simulation(),
});

const OTHER = 'http://other.example/ubuntu noble/main amd64 Packages';
const [HEADER, ...ENTRY] = policy().split('  Version table:\n');
/** The same version as `policy()`'s, in an entry of its own that only another place offers. */
const OTHER_ENTRY = ['     1.7.1-3build1 -1', `         -1 ${OTHER}`].join('\n');

/** Answers of `apt-cache policy jq` in which the candidate is not only, or not readably, the archive's. */
const NOT_ONLY_OFFICIAL = [
  ['also offers it elsewhere, below zero', `${policy()}\n         -1 ${OTHER}`],
  ['lists it again from elsewhere, first', `${HEADER}  Version table:\n${OTHER_ENTRY}\n${ENTRY}`],
  ['lists it again from elsewhere, last', `${policy()}\n${OTHER_ENTRY}`],
  ['has a place with no readable priority', `${policy()}\n        ??? ${OTHER}`],
  ['has a place cut short', `${policy()}\n        500 http://other.example/ubuntu noble/main`],
  [
    'has a place indented less than apt writes it',
    `${policy()}\n      500 ${ARCHIVE} noble/main amd64 Packages`,
  ],
  ['has a version with no readable priority', `${policy()}\n     1.6-2 ???`],
  ['has a line of another kind', `${policy()}\n  nothing else to say`],
  ['has no heading the office knows', policy().replace('Version table', 'Tabela')],
] as const;

describe('DebianInstaller install', () => {
  it.each(NOT_ONLY_OFFICIAL)('runs nothing when the version table %s', async (_case, stdout) => {
    // Arrange
    const { installer: subject, runner } = installer({
      ...OFFICIAL_ANSWERS(),
      [POLICY]: { stdout },
      [INSTALL]: {},
    });

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure?.why).toBe('source-changed');
    expect(runner.changes).toEqual([]);
  });

  it.each([
    ['another archive', 'Other:1/noble [amd64]'],
    ['another archive beside the official one', 'Ubuntu:24.04/noble, Other:1/noble [amd64]'],
    ['a site with no release file', 'other.example [amd64]'],
    ['no archive', '[amd64]'],
  ])('runs nothing when the simulation names %s', async (_case, archives) => {
    // Arrange
    const { installer: subject, runner } = installer({
      ...OFFICIAL_ANSWERS(),
      [SIMULATE]: simulation([`Inst jq (1.7.1-3build1 ${archives})`]),
      [INSTALL]: {},
    });

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure?.why).toBe('source-changed');
    expect(runner.changes).toEqual([]);
  });

  it('runs when the simulation names several of the archive’s own pockets', async () => {
    // Arrange
    const pockets = 'Ubuntu:24.04/noble-updates, Ubuntu:24.04/noble-security [amd64]';
    const { installer: subject } = installer({
      ...OFFICIAL_ANSWERS(),
      [SIMULATE]: simulation([`Inst jq [1.6-2] (1.7.1-3build1 ${pockets}) []`]),
      [INSTALL]: {},
    });

    // Act
    const [done] = await subject.install(approved());

    // Assert
    expect(done).toBe(true);
  });

  it('checks the archive and the system’s dialog again, then runs apt through pkexec, which the office cannot stop (SC-20)', async () => {
    // Arrange
    const { installer: subject, runner } = installer({ ...OFFICIAL_ANSWERS(), [INSTALL]: {} });

    // Act
    const [done, failure] = await subject.install(approved());

    // Assert
    expect(failure).toBeUndefined();
    expect(done).toBe(true);
    expect(runner.runs.map((run) => [run.program, ...run.args].join(' '))).toEqual([
      POLICY,
      'apt-cache policy',
      PKACTION,
      ACTIONS,
      SIMULATE,
      POLICY,
    ]);
    expect(runner.changes.map((run) => [run.program, ...run.args, run.limits.canStop])).toEqual([
      [...INSTALL.split(' '), false],
    ]);
  });

  it('runs the approved version even when the archive now offers a newer one', async () => {
    // Arrange
    const newer = policy({ candidate: '1.8-1' });
    const { installer: subject } = installer({
      [POLICY]: {
        stdout: `${newer}\n     1.7.1-3build1 500\n        500 ${ARCHIVE} noble/main amd64 Packages`,
      },
      'apt-cache policy': { stdout: OFFICIAL },
      [SIMULATE]: simulation(),
      [INSTALL]: {},
    });

    // Act
    const [done] = await subject.install(approved());

    // Assert
    expect(done).toBe(true);
  });

  it('runs when every package apt would bring, new or upgraded, is from the official archive', async () => {
    // Arrange
    const { installer: subject } = installer({
      ...OFFICIAL_ANSWERS(),
      [SIMULATE]: simulation(
        [
          `Inst libonig5 [6.9.8] (6.9.9-1 ${NEWER})`,
          `Inst libjq1 (1.7.1-3build1 ${NEWER})`,
          `Inst jq (1.7.1-3build1 ${NEWER})`,
        ],
        '1 upgraded, 2 newly installed, 0 to remove and 0 not upgraded.',
      ),
      'apt-cache policy libonig5 libjq1 jq': {
        stdout: [
          dependency('libonig5', '6.9.9-1'),
          dependency('libjq1', '1.7.1-3build1'),
          policy(),
        ].join('\n'),
      },
      [INSTALL]: {},
    });

    // Act
    const [done] = await subject.install(approved());

    // Assert
    expect(done).toBe(true);
  });

  it('asks about no package when the simulation would unpack none', async () => {
    // Arrange
    const { installer: subject, runner } = installer({
      ...OFFICIAL_ANSWERS(),
      [SIMULATE]: simulation([]),
      [INSTALL]: {},
    });

    // Act
    const [done] = await subject.install(approved());

    // Assert
    expect(done).toBe(true);
    expect(runner.runs.at(-1)?.program).toBe('apt-get');
  });

  it('leaves an older version that is installed as it is: the simulation, told the same, unpacks nothing', async () => {
    // Arrange
    const { installer: subject, runner } = installer({
      ...OFFICIAL_ANSWERS(),
      [POLICY]: { stdout: policy({ installed: true }) },
      [SIMULATE]: simulation([], '0 upgraded, 0 newly installed, 0 to remove and 1 not upgraded.'),
      [INSTALL]: {},
      [STATUS]: { stdout: 'installed 1.6-2\n' },
    });

    // Act
    const [done] = await subject.install(approved());
    const [version] = await subject.installedVersion(approved().plan);

    // Assert
    expect([done, version]).toEqual([true, '1.6-2']);
    expect(runner.runs.map((run) => [run.program, ...run.args].join(' '))).toContain(SIMULATE);
    expect(runner.changes.map((run) => run.args)).toEqual([INSTALL.split(' ').slice(1)]);
    expect(SIMULATE).toContain('--no-upgrade');
  });

  const BOTH = 'apt-cache policy libjq1 jq';
  const withDependency = simulation([
    `Inst libjq1 (1.7.1-3build1 ${NEWER})`,
    `Inst jq (1.7.1-3build1 ${NEWER})`,
  ]);

  it.each([
    [
      'would remove a package',
      { [SIMULATE]: simulation([`Inst jq (1.7.1-3build1 ${NEWER})`, 'Remv moreutils [0.67]']) },
      'would-remove',
    ],
    [
      'would purge a package',
      { [SIMULATE]: simulation([`Inst jq (1.7.1-3build1 ${NEWER})`, 'Purg moreutils [0.67]']) },
      'would-remove',
    ],
    [
      'counts a removal in its summary',
      {
        [SIMULATE]: simulation(
          [`Inst jq (1.7.1-3build1 ${NEWER})`],
          '0 upgraded, 1 newly installed, 1 to remove and 3 not upgraded.',
        ),
      },
      'would-remove',
    ],
    [
      'is stopped by `--no-remove`',
      {
        [SIMULATE]: {
          code: 100,
          stderr: 'E: Packages need to be removed but remove is disabled.',
        },
      },
      'would-remove',
    ],
    ['cannot be simulated', { [SIMULATE]: { code: 100, stderr: 'E: locked' } }, 'unchecked'],
    ['takes too long to simulate', { [SIMULATE]: 'timeout' }, 'unchecked'],
    ['prints no summary', { [SIMULATE]: { stdout: 'Inst jq (1.7.1-3build1 x)' } }, 'unchecked'],
    [
      'names fewer packages than its summary counts',
      {
        [SIMULATE]: simulation(
          [`Inst jq (1.7.1-3build1 ${NEWER})`],
          '0 upgraded, 2 newly installed, 0 to remove and 3 not upgraded.',
        ),
      },
      'unchecked',
    ],
    [
      'prints a package line the office cannot read',
      { [SIMULATE]: simulation(['Inst jq']) },
      'unchecked',
    ],
    ['cannot ask about what it brings', { [SIMULATE]: withDependency }, 'unchecked'],
    [
      'would bring a dependency from another archive',
      {
        [SIMULATE]: withDependency,
        [BOTH]: {
          stdout: [
            dependency('libjq1', '1.7.1-3build1', '500 http://evil.example/u noble/main'),
            policy(),
          ].join('\n'),
        },
      },
      'source-changed',
    ],
    [
      'would bring a dependency apt answers nothing about',
      { [SIMULATE]: withDependency, [BOTH]: { stdout: policy() } },
      'source-changed',
    ],
    [
      'would bring a dependency apt cannot list',
      { [SIMULATE]: withDependency, [BOTH]: { code: 100 } },
      'unchecked',
    ],
    [
      'apt answers about a pattern, not the one name',
      { [POLICY]: { stdout: `${policy()}\n${dependency('jq2', '1')}` } },
      'source-changed',
    ],
    [
      'apt answers about another name',
      { [POLICY]: { stdout: policy().replace('jq:', 'jqx:') } },
      'source-changed',
    ],
    [
      'polkit asks less of a remote session',
      { [PKACTION]: polkit('auth_admin', 'yes') },
      'you-run-it',
    ],
    [
      'polkit asks less of an inactive session',
      { [PKACTION]: polkit('auth_admin', 'auth_admin', 'auth_admin_keep') },
      'you-run-it',
    ],
    [
      'apt-get has a polkit action of its own',
      { [ACTIONS]: actions('/usr/bin/apt-get') },
      'you-run-it',
    ],
    ['polkit cannot list its actions', { [ACTIONS]: { code: 1 } }, 'you-run-it'],
  ] as const)('runs nothing when apt or polkit %s', async (_case, answers, why) => {
    // Arrange
    const { installer: subject, runner } = installer({
      ...OFFICIAL_ANSWERS(),
      [INSTALL]: {},
      ...answers,
    });

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure?.why).toBe(why);
    expect(runner.changes).toEqual([]);
  });

  it('runs nothing when apt answers with two headers for the package', async () => {
    // Arrange
    const { installer: subject, runner } = installer({
      [POLICY]: { stdout: `${policy()}\n${policy()}` },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure?.why).toBe('source-changed');
    expect(runner.changes).toEqual([]);
  });

  it('calls it cancelled when the person closes the dialog', async () => {
    // Arrange
    const { installer: subject } = installer({
      ...OFFICIAL_ANSWERS(),
      [INSTALL]: { code: 126 },
    });

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure?.why).toBe('cancelled');
  });

  it.each([
    [
      'the approved version is not offered any more',
      { [POLICY]: { stdout: policy({ candidate: '1.8-1' }) } },
      {},
      'source-changed',
    ],
    [
      'it now comes from another archive',
      {
        [POLICY]: {
          stdout: policy({ sources: ['500 http://evil.example/u noble/main amd64 Packages'] }),
        },
      },
      {},
      'source-changed',
    ],
    ['apt cannot be asked about it', { [POLICY]: 'timeout' }, {}, 'unchecked'],
    ['apt answers with an error', { [POLICY]: { code: 100 } }, {}, 'unchecked'],
    ['the package files cannot be listed', { 'apt-cache policy': 'timeout' }, {}, 'unchecked'],
    ['the system is not one it installs on', {}, { osRelease: 'ID=fedora\n' }, 'unchecked'],
    ['the system says nothing of itself', {}, { osRelease: undefined }, 'unchecked'],
    ['there is no desktop session any more', {}, { desktop: false }, 'you-run-it'],
    ['pkexec is gone', {}, { pkexec: false }, 'you-run-it'],
    [
      'polkit keeps the admin login (SC-23)',
      { [PKACTION]: polkit('auth_admin_keep') },
      {},
      'you-run-it',
    ],
    ['polkit asks nothing', { [PKACTION]: polkit('yes') }, {}, 'you-run-it'],
    ['polkit cannot be asked', { [PKACTION]: 'missing' }, {}, 'you-run-it'],
    ['polkit does not know the action', { [PKACTION]: { code: 1 } }, {}, 'you-run-it'],
  ] as const)('runs nothing when %s', async (_case, answers, host, why) => {
    // Arrange
    const { installer: subject, runner } = installer(
      { ...OFFICIAL_ANSWERS(), [INSTALL]: {}, ...answers },
      host,
    );

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure?.why).toBe(why);
    expect(runner.changes).toEqual([]);
  });

  it.each([
    ['is one the person runs', { elevation: 'you-run-it' }],
    ['is another manager’s', { plan: { ...approved().plan, method: 'brew' } }],
  ] as const)('runs nothing when the plan %s', async (_case, changes) => {
    // Arrange
    const { installer: subject, runner } = installer(OFFICIAL_ANSWERS());

    // Act
    const [, failure] = await subject.install(approved(changes));

    // Assert
    expect(failure?.why).toBe('you-run-it');
    expect([...runner.runs, ...runner.changes]).toEqual([]);
  });

  it('leaves it to the person when planning finds polkit keeps the admin login (SC-23)', async () => {
    // Arrange
    const { installer: subject } = installer({
      ...OFFICIAL_ANSWERS(),
      [PKACTION]: polkit('auth_admin_keep'),
    });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.elevation).toBe('you-run-it');
    expect(resolved?.command).toMatch(/^sudo apt-get /);
  });

  it.each([
    ['another argument list', { argv: [...approved().plan.argv, '--allow-unauthenticated'] }],
    [
      'an argument list from before `--no-remove`',
      { argv: ['install', '--yes', '--no-install-recommends', 'jq=1.7.1-3build1'] },
    ],
    [
      'the command from before `--no-upgrade`, which the card showed then',
      {
        argv: APT_ARGS.replace('--no-upgrade ', '').split(' '),
        display: `apt-get ${APT_ARGS.replace('--no-upgrade ', '')}`,
      },
    ],
    ['another program', { program: 'sh' }],
    ['another command shown', { display: 'apt-get install jq' }],
    ['a package id that is not one', { packageId: 'jq;reboot' }],
  ])('runs nothing when the stored plan has %s', async (_case, changes) => {
    // Arrange
    const { installer: subject, runner } = installer({ ...OFFICIAL_ANSWERS(), [INSTALL]: {} });

    // Act
    const [, failure] = await subject.install(
      approved({ plan: { ...approved().plan, ...changes } }),
    );

    // Assert
    expect(failure?.why).toBe('plan-changed');
    expect([...runner.runs, ...runner.changes]).toEqual([]);
  });

  it.each([
    ['the version of an installed package', 'installed 1.7.1-3build1\n', '1.7.1-3build1'],
    [
      'the installed architecture’s version, with another one removed',
      'config-files 1.6-2\ninstalled 1.7.1-3build1\n',
      '1.7.1-3build1',
    ],
    ['nothing for a package removed but not purged', 'config-files 1.7.1-3build1\n', undefined],
    ['nothing for a package left half-configured', 'half-configured 1.7.1-3build1\n', undefined],
    ['nothing for a package dpkg knows but never installed', 'not-installed \n', undefined],
  ])('reads from dpkg’s record %s', async (_case, stdout, expected) => {
    // Arrange
    const { installer: subject, runner } = installer({ [STATUS]: { stdout } });

    // Act
    const [version, failure] = await subject.installedVersion(approved().plan);

    // Assert
    expect(failure).toBeUndefined();
    expect(version).toBe(expected);
    expect(runner.changes).toEqual([]);
  });

  it('says not installed when dpkg has no such package', async () => {
    // Arrange
    const { installer: subject } = installer({ [STATUS]: { code: 1 } });

    // Act
    const [version, failure] = await subject.installedVersion(approved().plan);

    // Assert
    expect(failure).toBeUndefined();
    expect(version).toBeUndefined();
  });

  it.each([
    ['dpkg is not there', 'missing'],
    ['dpkg takes too long', 'timeout'],
    ['dpkg fails', { code: 2 }],
    ['dpkg answers nothing', { stdout: '' }],
    ['dpkg records an installed package with no version', { stdout: 'installed \n' }],
  ] as const)('says it could not ask when %s', async (_case, answer) => {
    // Arrange
    const { installer: subject } = installer({ [STATUS]: answer });

    // Act
    const [, failure] = await subject.installedVersion(approved().plan);

    // Assert
    expect(failure?.why).toBe('unchecked');
  });
});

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
        argv: APT_ARGS.split(' '),
        packageId: 'jq',
        version: '1.7.1-3build1',
        display: `apt-get ${APT_ARGS}`,
      },
      source: 'Ubuntu noble main',
      publisherVerified: false,
      scope: 'machine',
      elevation: 'os-prompt',
      command: `/usr/bin/pkexec --disable-internal-agent /usr/bin/apt-get ${APT_ARGS}`,
      known: true,
      managerSays: { origin: 'Ubuntu noble main' },
    });
    expect(runner.runs.map((run) => [run.program, ...run.args])).toEqual([
      ['apt-cache', 'policy', 'jq'],
      ['apt-cache', 'policy'],
      PKACTION.split(' '),
      ACTIONS.split(' '),
    ]);
  });

  it.each([
    ['apt reads the id as a pattern', `${policy()}\n${dependency('jq2', '1')}`],
    ['apt answers about another package', policy().replace('jq:', 'jqx:')],
  ])('plans nothing when %s', async (_case, stdout) => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved).toBeUndefined();
    expect(failure?.why).toBe('not-in-manager');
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
    expect(resolved?.command).toBe(`sudo apt-get ${APT_ARGS}`);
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

  it('reads past blank lines in the version table', async () => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout: `${policy()}\n\n` },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.plan.version).toBe('1.7.1-3build1');
  });

  it('accepts the installed version, a phased update and an entry below zero, all from the archive', async () => {
    // Arrange
    const stdout = [
      policy(),
      '     1.7.1-2 500 (phased 10%)',
      `        500 ${ARCHIVE} noble/main amd64 Packages`,
      ' *** 1.6-2 -1',
      `         -1 ${ARCHIVE} noble/main amd64 Packages`,
      '        100 /var/lib/dpkg/status',
    ].join('\n');
    const { installer: subject } = installer({
      [POLICY]: { stdout },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure).toBeUndefined();
    expect(resolved?.source).toBe('Ubuntu noble main');
  });

  it.each(NOT_ONLY_OFFICIAL)('plans nothing when the version table %s', async (_case, stdout) => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved).toBeUndefined();
    expect(failure?.why).toBe('untrusted-source');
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
    ['500', 'a label with a space', ['     release o=Other,l=Other CE']],
    ['-1', 'a label with a space', ['     release o=Other,l=Other CE']],
    ['500', 'no release line', []],
    ['-1', 'no release line', []],
  ])(
    'refuses a repository at %s on the mirror’s host with %s, followed by a cdrom that reads as Ubuntu',
    async (priority, _name, release) => {
      // Arrange
      const mirror = 'http://mirror.example/ubuntu';
      const outside = 'http://mirror.example/other noble/main';
      const { installer: subject } = installer(
        {
          [POLICY]: {
            stdout: policy({
              sources: [
                `500 ${mirror} noble/main amd64 Packages`,
                `${priority.padStart(3)} ${outside} amd64 Packages`,
              ],
            }),
          },
          'apt-cache policy': {
            stdout: [
              'Package files:',
              ` 500 ${mirror} noble/main amd64 Packages`,
              `     release ${UBUNTU_RELEASE}`,
              '     origin mirror.example',
              ` ${priority.padStart(3)} ${outside} amd64 Packages`,
              ...release,
              '     origin mirror.example',
              ' 500 cdrom:[Ubuntu 24.04]/ noble/main amd64 Packages',
              `     release ${UBUNTU_RELEASE}`,
              'Pinned packages:',
            ].join('\n'),
          },
        },
        { mirrors: ['mirror.example'] },
      );

      // Act
      const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

      // Assert
      expect(resolved).toBeUndefined();
      expect(failure?.why).toBe('untrusted-source');
    },
  );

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

  const OTHER_PLACES = [
    ['a repository listed with the suite /', '500 https://other.example/repo  Packages'],
    [
      'a CD-ROM whose disc name has spaces',
      '500 cdrom:[Debian GNU/Linux 12 _Bookworm_ - Official amd64 DVD]/ bookworm/main amd64 Packages',
    ],
  ] as const;

  it.each(OTHER_PLACES)(
    'accepts the candidate when %s offers only another version',
    async (_name, place) => {
      // Arrange
      const { installer: subject } = installer({
        [POLICY]: { stdout: `${policy()}\n     1.6-2 500\n        ${place}` },
        'apt-cache policy': { stdout: OFFICIAL },
      });

      // Act
      const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

      // Assert
      expect(failure).toBeUndefined();
      expect(resolved?.source).toBe('Ubuntu noble main');
    },
  );

  it.each(OTHER_PLACES)('refuses the candidate when %s offers it too', async (_name, place) => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: {
        stdout: policy({ sources: [`500 ${ARCHIVE} noble/main amd64 Packages`, place] }),
      },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('untrusted-source');
  });

  it('accepts the candidate also offered by an official pocket pinned below zero', async () => {
    // Arrange
    const proposed = `${ARCHIVE} noble-proposed/main`;
    const { installer: subject } = installer({
      [POLICY]: {
        stdout: policy({
          sources: [`500 ${ARCHIVE} noble/main amd64 Packages`, ` -1 ${proposed} amd64 Packages`],
        }),
      },
      'apt-cache policy': {
        stdout: files(
          [`${ARCHIVE} noble/main`, UBUNTU_RELEASE, 'archive.ubuntu.com'],
          [proposed, UBUNTU_RELEASE.replace('a=noble', 'a=noble-proposed'), 'archive.ubuntu.com'],
        ).replace(` 500 ${proposed}`, `  -1 ${proposed}`),
      },
    });

    // Act
    const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure).toBeUndefined();
    expect(resolved?.source).toBe('Ubuntu noble main');
  });

  it('reads a place with a four-digit priority, at seven spaces', async () => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: {
        stdout: policy().replace('        500 ', '       1001 '),
      },
      'apt-cache policy': { stdout: OFFICIAL },
    });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.source).toBe('Ubuntu noble main');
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

  it('plans nothing when apt answers with two headers for the id', async () => {
    // Arrange
    const { installer: subject } = installer({
      [POLICY]: { stdout: `${policy()}\n${policy()}` },
      'apt-cache policy': { stdout: OFFICIAL },
      'apt-cache search --names-only jq': { stdout: '' },
    });

    // Act
    const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved).toBeUndefined();
    expect(failure).toBeDefined();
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
