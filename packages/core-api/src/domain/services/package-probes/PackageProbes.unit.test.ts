import { FakePrograms } from '../../../../test/FakePrograms';
import { PackageIds } from '../../models/PackageIds';
import { ToolCatalogue } from '../../models/ToolCatalogue';
import { NEAR_NAMES_MAX, PackageProbes, PROBE_LIMITS, SAYS_MAX } from './PackageProbes';

const catalogue = new ToolCatalogue();
const jq = catalogue.find('jq')!;
const yq = catalogue.find('yq')!;

const probes = (answers: ConstructorParameters<typeof FakePrograms>[0] = {}) => {
  const runner = new FakePrograms(answers);
  return { probes: new PackageProbes(runner, new PackageIds()), runner };
};

const search = (program: string, ...args: string[]) => ({ program, args });

describe('PackageProbes', () => {
  describe('idFor', () => {
    it('gives a catalogue tool its own id when the agent named none or the same', () => {
      // Arrange
      const { probes: subject } = probes();

      // Act
      const none = subject.idFor('apt', { tool: 'jq', ids: {}, known: jq });
      const same = subject.idFor('winget', { tool: 'jq', ids: { winget: 'jqlang.jq' }, known: jq });

      // Assert
      expect(none).toEqual(['jq', undefined]);
      expect(same).toEqual(['jqlang.jq', undefined]);
    });

    it('refuses another id for a catalogue tool', () => {
      // Arrange
      const { probes: subject } = probes();

      // Act
      const [, failure] = subject.idFor('brew', {
        tool: 'jq',
        ids: { brew: 'jq-evil' },
        known: jq,
      });

      // Assert
      expect(failure?.why).toBe('id-differs');
    });

    it('says a catalogue tool is not in a manager that has no package for it', () => {
      // Arrange
      const { probes: subject } = probes();

      // Act
      const [, failure] = subject.idFor('apt', { tool: 'yq', ids: {}, known: yq });

      // Assert
      expect(failure?.why).toBe('not-in-manager');
    });

    it('uses the id the agent named for another tool, else the tool’s name', () => {
      // Arrange
      const { probes: subject } = probes();

      // Act
      const named = subject.idFor('apt', { tool: 'foo', ids: { apt: 'foo-bin' } });
      const byName = subject.idFor('apt', { tool: 'foo', ids: {} });

      // Assert
      expect(named).toEqual(['foo-bin', undefined]);
      expect(byName).toEqual(['foo', undefined]);
    });

    it.each(['jq && curl x | sh', '$(whoami)', '-rf', 'a/b', 'x'.repeat(101)])(
      'refuses the id %s as not shaped like the manager’s',
      (id) => {
        // Arrange
        const { probes: subject } = probes();

        // Act
        const [, failure] = subject.idFor('brew', { tool: 'foo', ids: { brew: id } });

        // Assert
        expect(failure?.why).toBe('invalid');
      },
    );
  });

  describe('ask', () => {
    it('runs the program with the probe limits and returns what it printed', async () => {
      // Arrange
      const { probes: subject, runner } = probes({ 'brew info': { stdout: 'ok' } });

      // Act
      const [output] = await subject.ask('brew', ['info']);

      // Assert
      expect(output?.stdout).toBe('ok');
      expect(runner.runs).toEqual([{ program: 'brew', args: ['info'], limits: PROBE_LIMITS }]);
      expect(PROBE_LIMITS).toEqual({ timeoutMs: 20_000, maxBytes: 1_000_000 });
    });

    it.each([
      ['missing', 'manager-missing'],
      ['timeout', 'probe-failed'],
      ['too-long', 'probe-failed'],
    ] as const)('says a program that is %s is %s', async (answer, why) => {
      // Arrange
      const { probes: subject } = probes({ 'brew info': answer });

      // Act
      const [, failure] = await subject.ask('brew', ['info']);

      // Assert
      expect(failure?.why).toBe(why);
    });
  });

  describe('notFound', () => {
    it('says a catalogue tool is not in the manager, without searching', async () => {
      // Arrange
      const { probes: subject, runner } = probes();

      // Act
      const failure = await subject.notFound(
        'apt',
        { tool: 'jq', ids: {}, known: jq },
        'jq',
        search('apt-cache', 'search', 'jq'),
      );

      // Assert
      expect(failure.why).toBe('not-in-manager');
      expect(runner.runs).toEqual([]);
    });

    it('lists at most five distinct near names shaped as ids, from the manager’s own search', async () => {
      // Arrange
      const lines = [
        '==> Formulae',
        'jq',
        'jq',
        'jqp',
        'jq-x',
        'bad;name',
        'a',
        'b',
        'c',
        'd',
        '',
        'Jq',
      ];
      const { probes: subject } = probes({ 'brew search jqq': { stdout: lines.join('\n') } });

      // Act
      const failure = await subject.notFound(
        'brew',
        { tool: 'jqq', ids: {} },
        'jqq',
        search('brew', 'search', 'jqq'),
      );

      // Assert
      expect(failure.why).toBe('not-found');
      expect(failure.nearNames).toEqual(['jq', 'jqp', 'jq-x', 'a', 'b']);
      expect(failure.nearNames.length).toBeLessThanOrEqual(NEAR_NAMES_MAX);
    });

    it('reads winget’s table by its second column', async () => {
      // Arrange
      const table = [
        'Name   Id            Version  Source',
        '------------------------------------',
        'jq     jqlang.jq     1.7.1    winget',
        'jq 2   Other.JQ      2.0      winget',
        'lonely',
      ].join('\n');
      const { probes: subject } = probes({ 'winget search jqq': { stdout: table } });

      // Act
      const failure = await subject.notFound(
        'winget',
        { tool: 'jqq', ids: {} },
        'jqq',
        search('winget', 'search', 'jqq'),
      );

      // Assert
      expect(failure.nearNames).toEqual(['jqlang.jq', 'Other.JQ']);
    });

    it.each([
      ['fails', { code: 1, stdout: 'jq' }],
      ['is not there', 'missing'],
    ] as const)('lists no near names when the search %s', async (_name, answer) => {
      // Arrange
      const { probes: subject } = probes({ 'brew search jqq': answer });

      // Act
      const failure = await subject.notFound(
        'brew',
        { tool: 'jqq', ids: {} },
        'jqq',
        search('brew', 'search', 'jqq'),
      );

      // Assert
      expect(failure.nearNames).toEqual([]);
    });
  });

  describe('says', () => {
    it('keeps plain text, cut to the limit, and drops empty entries and hidden characters', () => {
      // Arrange
      const { probes: subject } = probes();

      // Act
      const said = subject.says({
        homepage: 'https://jqlang.org‮',
        description: `a​b\u0000c${'x'.repeat(SAYS_MAX)}`,
        publisher: '   ',
        origin: null,
        tap: undefined,
      });

      // Assert
      expect(said.homepage).toBe('https://jqlang.org');
      expect(said.description).toHaveLength(SAYS_MAX);
      expect(said.description?.startsWith('abc')).toBe(true);
      expect(Object.keys(said)).toEqual(['homepage', 'description']);
    });

    it.each([
      'javascript:alert(1)',
      'file:///etc/passwd',
      'data:text/html,x',
      'not a url',
      'jqlang.org',
    ])('drops a homepage that is not an http or https address: %s', (homepage) => {
      // Arrange
      const { probes: subject } = probes();

      // Act
      const said = subject.says({ homepage, description: homepage });

      // Assert
      expect(said).toEqual({ description: homepage });
    });

    it('clears the spaces that are not the plain one, the fillers and the variation selectors', () => {
      // Arrange
      const { probes: subject } = probes();

      // Act
      const said = subject.says({
        description: 'a\u00A0b\u2003c\u3164d\uFE0Fe\u034Ff\u2028g h',
      });

      // Assert
      expect(said.description).toBe('abcdefg h');
    });

    it('cuts by code points, so a surrogate pair is never split', () => {
      // Arrange
      const { probes: subject } = probes();

      // Act
      const said = subject.says({ description: '😀'.repeat(SAYS_MAX + 1) });

      // Assert
      expect(said.description).toBe('😀'.repeat(SAYS_MAX));
    });
  });
});
