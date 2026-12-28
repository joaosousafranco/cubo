import { FakePrograms } from '../../../test/FakePrograms';
import { InstallPlans } from '../../domain/models/InstallPlans';
import { PackageIds } from '../../domain/models/PackageIds';
import type { ResolvedInstall } from '../../domain/models/ResolvedInstall';
import { ToolCatalogue } from '../../domain/models/ToolCatalogue';
import { PackageInstalls } from '../../domain/services/package-installs/PackageInstalls';
import { PackageProbes } from '../../domain/services/package-probes/PackageProbes';
import { WindowsInstaller } from './WindowsInstaller';

const jq = new ToolCatalogue().find('jq')!;
const SHOW =
  'winget show --id jqlang.jq --exact --source winget --accept-source-agreements --disable-interactivity';
/** Just before a run winget is asked about the version that will be installed. */
const SHOW_APPROVED = `${SHOW} --version 1.7.1`;

const shown = (lines: Partial<Record<string, string>> = {}) =>
  [
    'Found jq [jqlang.jq]',
    `Version: ${lines.Version ?? '1.7.1'}`,
    ...(lines.Publisher === '' ? [] : [`Publisher: ${lines.Publisher ?? 'jqlang'}`]),
    'Homepage: https://jqlang.org',
    'Description: Command-line JSON processor',
    ...(lines.Source ? [`Source: ${lines.Source}`] : []),
    'Installer:',
    ...(lines.Scope ? [`  Scope: ${lines.Scope}`] : []),
    '  Installer Type: portable',
  ].join('\n');

const installer = (answers: ConstructorParameters<typeof FakePrograms>[0]) => {
  const runner = new FakePrograms(answers);
  const ids = new PackageIds();
  return {
    installer: new WindowsInstaller(
      new PackageProbes(runner, ids),
      new InstallPlans(ids),
      new PackageInstalls(runner),
      new ToolCatalogue(),
    ),
    runner,
  };
};

const [PLAN] = new InstallPlans(new PackageIds()).build({
  method: 'winget',
  packageId: 'jqlang.jq',
  version: '1.7.1',
});
const INSTALL = `winget ${PLAN!.argv.join(' ')}`;
const LIST =
  'winget list --id jqlang.jq --exact --source winget --accept-source-agreements --disable-interactivity';

/** The plan the person approved, as `resolve` made it. */
const approved = (changes: Partial<ResolvedInstall> = {}): ResolvedInstall => ({
  plan: PLAN!,
  source: 'winget',
  publisher: 'jqlang',
  publisherVerified: true,
  scope: 'user',
  elevation: 'none',
  command: PLAN!.display,
  known: true,
  managerSays: {},
  ...changes,
});

describe('WindowsInstaller install', () => {
  it.each([
    ['a run with no rights, which it may stop', 'none', true],
    ['a run Windows may ask about, which it may not', 'os-prompt', false],
  ] as const)(
    'asks winget about the package again and then runs the approved arguments: %s',
    async (_case, elevation, canStop) => {
      // Arrange
      const { installer: subject, runner } = installer({
        [SHOW_APPROVED]: { stdout: shown() },
        [INSTALL]: {},
      });

      // Act
      const [done, failure] = await subject.install(approved({ elevation }));

      // Assert
      expect(failure).toBeUndefined();
      expect(done).toBe(true);
      expect(runner.runs.map((run) => [run.program, ...run.args])).toEqual([
        SHOW_APPROVED.split(' '),
      ]);
      expect(runner.changes.map((run) => [run.program, ...run.args, run.limits.canStop])).toEqual([
        [...INSTALL.split(' '), canStop],
      ]);
    },
  );

  const record = (version: string) => ({
    stdout: `Name Id        Version Source\njq   jqlang.jq ${version}   winget\n`,
  });

  it.each([
    ['a restart finishes it (0x8A150109)', 0x8a150109],
    ['the PC restarts to finish it (0x8A15010B)', 0x8a15010b],
  ])('says a restart is pending when %s', async (_case, code) => {
    // Arrange
    const { installer: subject } = installer({
      [SHOW_APPROVED]: { stdout: shown() },
      [INSTALL]: { code },
    });

    // Act
    const [done, failure] = await subject.install(approved());

    // Assert
    expect({ done, failure }).toEqual({ done: 'restart-pending', failure: undefined });
  });

  describe.each([
    ['there is nothing newer (0x8A15002B)', 0x8a15002b],
    ['it is already installed (0x8A150061)', 0x8a150061],
  ])('when winget says %s', (_case, code) => {
    it.each([
      ['the approved version is recorded', record('1.7.1'), undefined],
      ['an older version is there, which was left as it is', record('1.6'), undefined],
      ['nothing is recorded', { code: 0x8a150014 }, 'other-version'],
      ['the record cannot be read', { code: 1 }, 'unchecked'],
    ] as const)('ends well only if a version is recorded: %s', async (_name, answer, why) => {
      // Arrange
      const { installer: subject } = installer({
        [SHOW_APPROVED]: { stdout: shown() },
        [INSTALL]: { code },
        [LIST]: answer,
      });

      // Act
      const [done, failure] = await subject.install(approved());

      // Assert
      expect(done).toBe(why === undefined ? true : undefined);
      expect(failure?.why).toBe(why);
    });
  });

  it('checks the record also for a run that ends after the time limit', async () => {
    // Arrange
    const { installer: subject } = installer({
      [SHOW_APPROVED]: { stdout: shown() },
      [INSTALL]: { laterEnds: { code: 0x8a15002b } },
      [LIST]: { code: 0x8a150014 },
    });
    const [, failure] = await subject.install(approved({ elevation: 'os-prompt' }));

    // Act
    const [, ended] = (await failure?.ended) ?? [];

    // Assert
    expect([failure?.why, ended?.why]).toEqual(['still-running', 'other-version']);
  });

  // The numbers are Microsoft's own (`returnCodes.md`), written out so a wrong constant fails here.
  it.each([
    ['a restart is needed before it can install (0x8A15010A)', 0x8a15010a, 'restart-needed'],
    ['there is no such package (0x8A150014)', 0x8a150014, 'source-changed'],
    ['there is no such version (0x8A150017)', 0x8a150017, 'source-changed'],
    ['the person refused (0x8A15010C)', 0x8a15010c, 'cancelled'],
    ['anything else went wrong', 1, 'exited'],
  ] as const)('reads how the run ended when %s', async (_case, code, why) => {
    // Arrange
    const { installer: subject } = installer({
      [SHOW_APPROVED]: { stdout: shown() },
      [INSTALL]: { code },
    });

    // Act
    const [done, failure] = await subject.install(approved());

    // Assert
    expect(done).toBe(why === undefined ? true : undefined);
    expect(failure?.why).toBe(why);
  });

  it('runs nothing when winget no longer has the approved version', async () => {
    // Arrange
    const { installer: subject, runner } = installer({
      [SHOW_APPROVED]: { code: 0x8a150017 },
      [INSTALL]: {},
    });

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure?.why).toBe('source-changed');
    expect(runner.changes).toEqual([]);
  });

  it.each([
    ['another package id', { argv: PLAN!.argv.map((a) => (a === 'jqlang.jq' ? 'evil.jq' : a)) }],
    ['an argument more', { argv: [...PLAN!.argv, '--override'] }],
    [
      'the command from before `--no-upgrade`, which the card showed then',
      {
        argv: PLAN!.argv.filter((a) => a !== '--no-upgrade'),
        display: PLAN!.display.replace(' --no-upgrade', ''),
      },
    ],
    ['another program', { program: 'cmd' }],
  ])('runs nothing when the stored plan has %s', async (_case, changes) => {
    // Arrange
    const { installer: subject, runner } = installer({ [SHOW_APPROVED]: { stdout: shown() } });

    // Act
    const [, failure] = await subject.install(approved({ plan: { ...PLAN!, ...changes } }));

    // Assert
    expect(failure?.why).toBe('plan-changed');
    expect([...runner.runs, ...runner.changes]).toEqual([]);
  });

  it.each([
    ['now names another publisher', { stdout: shown({ Publisher: 'other' }) }, 'source-changed'],
    ['now names no publisher', { stdout: shown({ Publisher: '' }) }, 'source-changed'],
    ['now comes from another source', { stdout: shown({ Source: 'msstore' }) }, 'source-changed'],
    [
      'answers with another package',
      { stdout: shown().replace('jqlang.jq', 'evil.jq') },
      'source-changed',
    ],
    ['is gone', { code: 1, stdout: 'No package found' }, 'source-changed'],
    ['cannot be asked about', 'timeout', 'unchecked'],
    ['gets an error from winget', { code: 1, stderr: 'boom' }, 'unchecked'],
    ['gets an answer it cannot read', { stdout: 'nonsense' }, 'unchecked'],
  ] as const)('runs nothing when the package %s', async (_case, answer, why) => {
    // Arrange
    const { installer: subject, runner } = installer({ [SHOW_APPROVED]: answer, [INSTALL]: {} });

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure?.why).toBe(why);
    expect(runner.changes).toEqual([]);
  });

  it.each([
    ['the catalogue pins another one', 'jqlang.jq'],
    ['the catalogue does not list the package', 'Jqq.Tool'],
  ])(
    'runs nothing when the stored plan and winget agree on a publisher but %s',
    async (_case, id) => {
      // Arrange
      const [plan] = new InstallPlans(new PackageIds()).build({
        method: 'winget',
        packageId: id,
        version: '1.7.1',
      });
      const { installer: subject, runner } = installer({
        [SHOW_APPROVED.replace('jqlang.jq', id)]: {
          stdout: shown({ Publisher: 'Somebody' }).replace('jqlang.jq', id),
        },
      });

      // Act
      const [, failure] = await subject.install(approved({ plan: plan!, publisher: 'Somebody' }));

      // Assert
      expect(failure?.why).toBe('source-changed');
      expect(runner.changes).toEqual([]);
    },
  );

  it.each([
    ['is one the person runs', { elevation: 'you-run-it' }],
    ['is another manager’s', { plan: { ...PLAN!, method: 'brew' } }],
  ] as const)('runs nothing when the plan %s', async (_case, changes) => {
    // Arrange
    const { installer: subject, runner } = installer({ [SHOW_APPROVED]: { stdout: shown() } });

    // Act
    const [, failure] = await subject.install(approved(changes));

    // Assert
    expect(failure?.why).toBe('you-run-it');
    expect([...runner.runs, ...runner.changes]).toEqual([]);
  });

  const table = (version: string) =>
    `Name Id        Version Source\n------------------------------\njq   jqlang.jq ${version}   winget\n`;

  it.each([
    ['the version in its table', { stdout: table('1.7.1') }, '1.7.1'],
    ['nothing when winget finds no such package installed', { code: 0x8a150014 }, undefined],
  ] as const)('reads from winget’s record %s', async (_case, answer, expected) => {
    // Arrange
    const { installer: subject, runner } = installer({ [LIST]: answer });

    // Act
    const [version, failure] = await subject.installedVersion(PLAN!);

    // Assert
    expect(failure).toBeUndefined();
    expect(version).toBe(expected);
    expect(runner.changes).toEqual([]);
  });

  it.each([
    ['winget cannot be asked', 'missing'],
    ['winget fails for another reason', { code: 1 }],
    ['no line names the package', { stdout: 'Name Id Version\n' }],
    ['the version is not known', { stdout: table('Unknown') }],
  ] as const)('says it could not ask when %s', async (_case, answer) => {
    // Arrange
    const { installer: subject } = installer({ [LIST]: answer });

    // Act
    const [, failure] = await subject.installedVersion(PLAN!);

    // Assert
    expect(failure?.why).toBe('unchecked');
  });

  it('reads winget’s code for no such package, in whatever language it answers', async () => {
    // Arrange
    const { installer: subject } = installer({ [SHOW_APPROVED]: { code: 0x8a150014 } });

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure?.why).toBe('source-changed');
  });
});

describe('WindowsInstaller', () => {
  it('plans winget’s install of a catalogue tool whose publisher is the pinned one, for the user', async () => {
    // Arrange
    const { installer: subject, runner } = installer({
      [SHOW]: { stdout: shown({ Scope: 'user' }) },
    });

    // Act
    const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure).toBeUndefined();
    expect(resolved?.plan.argv).toEqual([
      'install',
      '--id',
      'jqlang.jq',
      '--exact',
      '--source',
      'winget',
      '--scope',
      'user',
      '--version',
      '1.7.1',
      '--no-upgrade',
      '--accept-package-agreements',
      '--accept-source-agreements',
      '--disable-interactivity',
    ]);
    expect(resolved).toMatchObject({
      source: 'winget',
      publisher: 'jqlang',
      publisherVerified: true,
      scope: 'user',
      elevation: 'none',
      known: true,
      managerSays: {
        publisher: 'jqlang',
        homepage: 'https://jqlang.org',
        description: 'Command-line JSON processor',
      },
    });
    expect(resolved?.command).toBe(resolved?.plan.display);
    expect(runner.runs.map((run) => [run.program, ...run.args])).toEqual([SHOW.split(' ')]);
  });

  it('plans for the user, forced by the command, but says the system may ask, when the package lists no scope: its installer can raise its own rights', async () => {
    // Arrange
    const { installer: subject } = installer({ [SHOW]: { stdout: shown() } });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.scope).toBe('user');
    expect(resolved?.plan.argv).toContain('--scope');
    expect(resolved).toMatchObject({ elevation: 'os-prompt' });
  });

  it('plans for the machine, without the user scope and with Windows’ own prompt, when the package lists only that', async () => {
    // Arrange
    const { installer: subject } = installer({ [SHOW]: { stdout: shown({ Scope: 'machine' }) } });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved).toMatchObject({ scope: 'machine', elevation: 'os-prompt' });
    expect(resolved?.plan.argv).not.toContain('--scope');
    expect(resolved?.plan.argv).not.toContain('user');
    expect(resolved?.plan.display).toBe(
      'winget install --id jqlang.jq --exact --source winget --version 1.7.1 --no-upgrade --accept-package-agreements --accept-source-agreements --disable-interactivity',
    );
  });

  it('refuses a catalogue tool whose publisher differs from the pin, saying the publisher changed (SC-12)', async () => {
    // Arrange
    const { installer: subject } = installer({
      [SHOW]: { stdout: shown({ Publisher: 'Somebody' }) },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('publisher-changed');
    expect(failure?.message).toContain('changed');
  });

  it('refuses a catalogue tool whose package names no publisher', async () => {
    // Arrange
    const { installer: subject } = installer({ [SHOW]: { stdout: shown({ Publisher: '' }) } });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('publisher-changed');
  });

  it('refuses a catalogue tool whose catalogue entry pins no publisher', async () => {
    // Arrange
    const { installer: subject } = installer({ [SHOW]: { stdout: shown() } });

    // Act
    const [, failure] = await subject.resolve({
      tool: 'jq',
      ids: {},
      known: { ...jq, wingetPublisher: undefined },
    });

    // Assert
    expect(failure?.why).toBe('publisher-changed');
  });

  it('leaves a package that is not on the catalogue to the person, with its publisher unverified (Q-N1, SC-13)', async () => {
    // Arrange
    const { installer: subject } = installer({
      [SHOW]: { stdout: shown({ Publisher: 'Anyone' }) },
    });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: { winget: 'jqlang.jq' } });

    // Assert
    expect(resolved).toMatchObject({
      known: false,
      elevation: 'you-run-it',
      publisherVerified: false,
      publisher: 'Anyone',
    });
  });

  it('leaves out the publisher of a package that names none', async () => {
    // Arrange
    const { installer: subject } = installer({ [SHOW]: { stdout: shown({ Publisher: '' }) } });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: { winget: 'jqlang.jq' } });

    // Assert
    expect(resolved).not.toHaveProperty('publisher');
  });

  it.each([
    ['a source other than winget', shown({ Source: 'msstore' })],
    ['another package than the one asked for', shown().replace('[jqlang.jq]', '[Other.jq]')],
  ])('refuses an answer with %s', async (_name, stdout) => {
    // Arrange
    const { installer: subject } = installer({ [SHOW]: { stdout } });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('untrusted-source');
  });

  it('accepts the package id in any case, as winget does', async () => {
    // Arrange
    const { installer: subject } = installer({
      [SHOW]: { stdout: shown().replace('[jqlang.jq]', '[JQLang.JQ]') },
    });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(resolved?.plan.packageId).toBe('jqlang.jq');
  });

  it('refuses an id that is not shaped like winget’s before asking winget anything', async () => {
    // Arrange
    const { installer: subject, runner } = installer({});

    // Act
    const [, failure] = await subject.resolve({ tool: 'foo', ids: { winget: 'Foo.Bar; calc' } });

    // Assert
    expect(failure?.why).toBe('invalid');
    expect(runner.runs).toEqual([]);
  });

  it('says the manager is missing when winget is not at its fixed place (AC-C11)', async () => {
    // Arrange
    const { installer: subject } = installer({});

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('manager-missing');
  });

  it('lists near names from winget’s own search when it has no such package, for a tool not on the catalogue', async () => {
    // Arrange
    const show = SHOW.replace('jqlang.jq', 'Jqq.Tool');
    const { installer: subject } = installer({
      [show]: { code: 1, stdout: 'No package found matching input criteria.' },
      'winget search Jqq --source winget --accept-source-agreements --disable-interactivity': {
        stdout: 'Name  Id         Version  Source\n-----\njq    jqlang.jq  1.7.1    winget\n',
      },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jqq', ids: { winget: 'Jqq.Tool' } });

    // Assert
    expect(failure?.why).toBe('not-found');
    expect(failure?.nearNames).toEqual(['jqlang.jq']);
  });

  it('says the answer could not be read, not that the source is untrusted, when it has no package header (a localised winget)', async () => {
    // Arrange
    const { installer: subject } = installer({
      [SHOW]: { stdout: shown().replace('Found jq [jqlang.jq]', 'Encontrado jq') },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('probe-failed');
    expect(failure?.message).toBe('The answer of winget about the package could not be read.');
  });

  it.each([
    ['winget fails for another reason', { code: 1, stderr: 'boom' }, 'probe-failed'],
    ['it gives no version', { stdout: 'Found jq [jqlang.jq]\nPublisher: jqlang' }, 'probe-failed'],
    ['its version is not shaped like one', { stdout: shown({ Version: '1;calc' }) }, 'invalid'],
    ['it takes too long', 'timeout', 'probe-failed'],
  ] as const)('could not plan when %s', async (_name, answer, why) => {
    // Arrange
    const { installer: subject } = installer({ [SHOW]: answer });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe(why);
  });
});
