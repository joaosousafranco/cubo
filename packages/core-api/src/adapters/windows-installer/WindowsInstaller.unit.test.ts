import { FakePrograms } from '../../../test/FakePrograms';
import { InstallPlans } from '../../domain/models/InstallPlans';
import { PackageIds } from '../../domain/models/PackageIds';
import { ToolCatalogue } from '../../domain/models/ToolCatalogue';
import { PackageProbes } from '../../domain/services/package-probes/PackageProbes';
import { WindowsInstaller } from './WindowsInstaller';

const jq = new ToolCatalogue().find('jq')!;
const SHOW =
  'winget show --id jqlang.jq --exact --source winget --accept-source-agreements --disable-interactivity';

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
    installer: new WindowsInstaller(new PackageProbes(runner, ids), new InstallPlans(ids)),
    runner,
  };
};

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
      'winget install --id jqlang.jq --exact --source winget --version 1.7.1 --accept-package-agreements --accept-source-agreements --disable-interactivity',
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
