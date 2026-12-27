import { FakePrograms } from '../../../test/FakePrograms';
import { InstallPlans } from '../../domain/models/InstallPlans';
import { PackageIds } from '../../domain/models/PackageIds';
import type { ResolvedInstall } from '../../domain/models/ResolvedInstall';
import { ToolCatalogue } from '../../domain/models/ToolCatalogue';
import { PackageInstalls } from '../../domain/services/package-installs/PackageInstalls';
import { PackageProbes } from '../../domain/services/package-probes/PackageProbes';
import { MacInstaller } from './MacInstaller';

const jq = new ToolCatalogue().find('jq')!;
const INFO = 'brew info --json=v2 --formula jq';

const formula = (changes: Record<string, unknown> = {}) =>
  JSON.stringify({
    formulae: [
      {
        name: 'jq',
        tap: 'homebrew/core',
        desc: 'Lightweight and flexible command-line JSON processor',
        homepage: 'https://jqlang.org',
        versions: { stable: '1.7.1' },
        ...changes,
      },
    ],
    casks: [],
  });

const installer = (answers: ConstructorParameters<typeof FakePrograms>[0]) => {
  const runner = new FakePrograms(answers);
  const ids = new PackageIds();
  return {
    installer: new MacInstaller(
      new PackageProbes(runner, ids),
      new InstallPlans(ids),
      new PackageInstalls(runner),
    ),
    runner,
  };
};

const INSTALL = 'brew install --formula homebrew/core/jq';

/** The plan the person approved, as `resolve` made it. */
const approved = (changes: Partial<ResolvedInstall> = {}): ResolvedInstall => {
  const [plan] = new InstallPlans(new PackageIds()).build({
    method: 'brew',
    packageId: 'jq',
    version: '1.7.1',
  });
  return {
    plan: plan!,
    source: 'homebrew/core',
    publisherVerified: false,
    scope: 'user',
    elevation: 'none',
    command: plan!.display,
    known: true,
    managerSays: {},
    ...changes,
  };
};

describe('MacInstaller install', () => {
  it('asks brew about the formula again and then runs the approved arguments, which it may stop', async () => {
    // Arrange
    const { installer: subject, runner } = installer({
      [INFO]: { stdout: formula({ versions: { stable: '1.8.0' } }) },
      [INSTALL]: {},
    });

    // Act
    const [done, failure] = await subject.install(approved());

    // Assert
    expect(failure).toBeUndefined();
    expect(done).toBe(true);
    expect(runner.runs.map((run) => [run.program, ...run.args])).toEqual([INFO.split(' ')]);
    expect(runner.changes.map((run) => [run.program, ...run.args, run.limits.canStop])).toEqual([
      [...INSTALL.split(' '), true],
    ]);
  });

  it.each([
    ['now comes from another tap', { stdout: formula({ tap: 'evil/tap' }) }, 'source-changed'],
    ['was renamed', { stdout: formula({ name: 'jq2' }) }, 'source-changed'],
    [
      'is no formula any more',
      { code: 1, stderr: 'Error: No available formula' },
      'source-changed',
    ],
    ['cannot be asked about', 'timeout', 'unchecked'],
    ['gets an error from brew', { code: 1, stderr: 'boom' }, 'unchecked'],
    ['gets an answer it cannot read', { stdout: 'nonsense' }, 'unchecked'],
  ] as const)('runs nothing when the package %s', async (_case, answer, why) => {
    // Arrange
    const { installer: subject, runner } = installer({ [INFO]: answer, [INSTALL]: {} });

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure?.why).toBe(why);
    expect(runner.changes).toEqual([]);
  });

  it.each([
    ['is one the person runs', { elevation: 'you-run-it' }],
    ['is another manager’s', { plan: { ...approved().plan, method: 'apt' } }],
  ] as const)('runs nothing when the plan %s', async (_case, changes) => {
    // Arrange
    const { installer: subject, runner } = installer({ [INFO]: { stdout: formula() } });

    // Act
    const [, failure] = await subject.install(approved(changes));

    // Assert
    expect(failure?.why).toBe('you-run-it');
    expect([...runner.runs, ...runner.changes]).toEqual([]);
  });

  it.each([
    ['other arguments', { argv: ['install', '--formula', 'evil/tap/jq'] }],
    ['an argument more', { argv: [...approved().plan.argv, '--force'] }],
    ['another program', { program: 'sh' }],
    ['another line to show', { display: 'brew upgrade' }],
    ['an id no plan has', { packageId: 'jq;x' }],
  ])('runs nothing when the stored plan has %s', async (_case, changes) => {
    // Arrange
    const { installer: subject, runner } = installer({ [INFO]: { stdout: formula() } });

    // Act
    const [, failure] = await subject.install(
      approved({ plan: { ...approved().plan, ...changes } }),
    );

    // Assert
    expect(failure?.why).toBe('plan-changed');
    expect([...runner.runs, ...runner.changes]).toEqual([]);
  });

  it('passes on how the run ended', async () => {
    // Arrange
    const { installer: subject } = installer({
      [INFO]: { stdout: formula() },
      [INSTALL]: { code: 1, stderr: 'no disk' },
    });

    // Act
    const [, failure] = await subject.install(approved());

    // Assert
    expect(failure).toMatchObject({ why: 'exited', output: 'no disk' });
  });

  it.each([
    ['the approved version when it is one of them', { stdout: 'jq 1.7.1 1.8\n' }, '1.7.1'],
    ['else the highest, by number and not by name', { stdout: 'jq 1.10 1.9 1.6\n' }, '1.10'],
    ['nothing when it is not installed', { code: 1 }, undefined],
  ] as const)('reads from brew’s record %s', async (_case, answer, expected) => {
    // Arrange
    const { installer: subject, runner } = installer({ 'brew list --versions jq': answer });

    // Act
    const [version, failure] = await subject.installedVersion(approved().plan);

    // Assert
    expect(failure).toBeUndefined();
    expect(version).toBe(expected);
    expect(runner.changes).toEqual([]);
  });

  it.each([
    ['brew cannot be asked', 'missing'],
    ['brew fails', { code: 2 }],
    ['brew answers 1 with something on its error output', { code: 1, stderr: 'Error: broken' }],
    ['the line names no version', { stdout: 'jq\n' }],
    ['the text is no version', { stdout: 'jq $(x)\n' }],
    ['the version is too long to show', { stdout: `jq ${'1'.repeat(41)}\n` }],
  ] as const)('says it could not ask when %s', async (_case, answer) => {
    // Arrange
    const { installer: subject } = installer({ 'brew list --versions jq': answer });

    // Act
    const [, failure] = await subject.installedVersion(approved().plan);

    // Assert
    expect(failure?.why).toBe('unchecked');
  });
});

describe('MacInstaller', () => {
  it('plans brew’s install of a catalogue tool from the core tap, for the user, with no rights asked', async () => {
    // Arrange
    const { installer: subject, runner } = installer({ [INFO]: { stdout: formula() } });

    // Act
    const [resolved, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure).toBeUndefined();
    expect(resolved).toEqual({
      plan: {
        method: 'brew',
        program: 'brew',
        argv: ['install', '--formula', 'homebrew/core/jq'],
        packageId: 'jq',
        version: '1.7.1',
        display: 'brew install --formula homebrew/core/jq',
      },
      source: 'homebrew/core',
      publisherVerified: false,
      scope: 'user',
      elevation: 'none',
      command: 'brew install --formula homebrew/core/jq',
      known: true,
      managerSays: {
        homepage: 'https://jqlang.org',
        description: 'Lightweight and flexible command-line JSON processor',
        tap: 'homebrew/core',
      },
    });
    expect(runner.runs.map((run) => [run.program, ...run.args])).toEqual([
      ['brew', 'info', '--json=v2', '--formula', 'jq'],
    ]);
  });

  it('marks a tool that is not on the catalogue as not known', async () => {
    // Arrange
    const { installer: subject } = installer({ [INFO]: { stdout: formula() } });

    // Act
    const [resolved] = await subject.resolve({ tool: 'jq', ids: {} });

    // Assert
    expect(resolved?.known).toBe(false);
  });

  it('refuses a formula from another tap (SR-5)', async () => {
    // Arrange
    const { installer: subject } = installer({
      [INFO]: { stdout: formula({ tap: 'someone/tap' }) },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('untrusted-source');
  });

  it('refuses a formula that is another name than the id (renamed or an alias)', async () => {
    // Arrange
    const { installer: subject } = installer({ [INFO]: { stdout: formula({ name: 'jq-next' }) } });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('untrusted-source');
  });

  it('says the manager is missing when brew is not at a fixed place (AC-C11)', async () => {
    // Arrange
    const { installer: subject } = installer({});

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('manager-missing');
  });

  it('refuses an id that is not shaped like brew’s before asking brew anything', async () => {
    // Arrange
    const { installer: subject, runner } = installer({});

    // Act
    const [, failure] = await subject.resolve({ tool: 'foo', ids: { brew: 'foo; reboot' } });

    // Assert
    expect(failure?.why).toBe('invalid');
    expect(runner.runs).toEqual([]);
  });

  it('refuses a catalogue tool with another id than the catalogue’s', async () => {
    // Arrange
    const { installer: subject } = installer({});

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: { brew: 'jq-evil' }, known: jq });

    // Assert
    expect(failure?.why).toBe('id-differs');
  });

  it('lists near names when brew has no formula of that name, for a tool not on the catalogue', async () => {
    // Arrange
    const { installer: subject } = installer({
      'brew info --json=v2 --formula jqq': {
        code: 1,
        stderr: 'Error: No available formula with the name "jqq".',
      },
      'brew search --formula jqq': { stdout: 'jq\njqp\n' },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jqq', ids: {} });

    // Assert
    expect(failure?.why).toBe('not-found');
    expect(failure?.nearNames).toEqual(['jq', 'jqp']);
  });

  it('says a catalogue tool is not in brew when brew has no formula for it', async () => {
    // Arrange
    const { installer: subject } = installer({
      [INFO]: { code: 1, stderr: 'Error: No formulae found' },
    });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe('not-in-manager');
  });

  it.each([
    ['brew fails for another reason', { code: 1, stderr: 'Error: locked' }, 'probe-failed'],
    ['brew prints something that is not JSON', { stdout: 'nope' }, 'probe-failed'],
    ['brew prints JSON of another shape', { stdout: '{"formulae":"x"}' }, 'probe-failed'],
    [
      'brew describes two formulae',
      {
        stdout: JSON.stringify({
          formulae: [
            { name: 'jq', tap: 'homebrew/core', versions: { stable: '1' } },
            { name: 'jq', tap: 'homebrew/core', versions: { stable: '1' } },
          ],
        }),
      },
      'probe-failed',
    ],
    [
      'the formula has no stable version',
      { stdout: formula({ versions: { stable: null } }) },
      'probe-failed',
    ],
    [
      'the version is not shaped like one',
      { stdout: formula({ versions: { stable: '1; reboot' } }) },
      'invalid',
    ],
    ['brew takes too long', 'timeout', 'probe-failed'],
  ] as const)('could not plan when %s', async (_name, answer, why) => {
    // Arrange
    const { installer: subject } = installer({ [INFO]: answer });

    // Act
    const [, failure] = await subject.resolve({ tool: 'jq', ids: {}, known: jq });

    // Assert
    expect(failure?.why).toBe(why);
  });
});
