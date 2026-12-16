import { BUILT_IN_HARNESSES, CLAUDE_CODE_HARNESS_ID } from './BuiltInHarnesses';
import { BuiltInHarnessFailure } from './failures/BuiltInHarnessFailure';
import { InvalidHarnessFailure } from './failures/InvalidHarnessFailure';
import {
  configureEnvironment,
  createCustomHarness,
  type Harness,
  recordProbe,
  resolveModeId,
  setCompaction,
  setTierMap,
  splitCommandLine,
  updateHarness,
} from './Harness';

const claude = BUILT_IN_HARNESSES.find((h) => h.id === CLAUDE_CODE_HARNESS_ID)!;

describe('Harness', () => {
  describe('createCustomHarness', () => {
    it('creates a command harness', () => {
      const [harness] = createCustomHarness('h1', {
        name: ' My agent ',
        command: ' my-agent ',
        args: ['--acp'],
        env: { API_KEY: 'x' },
        description: ' Local ',
        modeMap: { yolo: 'full' },
      });

      expect(harness).toEqual({
        id: 'h1',
        name: 'My agent',
        description: 'Local',
        launch: { kind: 'command', command: 'my-agent', args: ['--acp'] },
        env: { API_KEY: 'x' },
        modeMap: { yolo: 'full' },
        builtIn: false,
      });
    });

    it('uses empty defaults', () => {
      const [harness] = createCustomHarness('h1', { name: 'A', command: 'a' });

      expect(harness).toEqual({
        id: 'h1',
        name: 'A',
        description: '',
        launch: { kind: 'command', command: 'a', args: [] },
        env: {},
        modeMap: {},
        builtIn: false,
      });
    });

    it.each([
      [{ name: ' ', command: 'a' }, 'A harness needs a name.'],
      [{ name: 'A', command: ' ' }, 'A harness needs a command to start its ACP agent.'],
      [{ name: 'A', command: 'a', env: { '1BAD': 'x' } }, '"1BAD" is not a valid environment variable name.'],
    ])('refuses %o', (input, reason) => {
      const [, failure] = createCustomHarness('h1', input);

      expect(failure).toEqual(new InvalidHarnessFailure(reason));
    });
  });

  const probed: Harness = {
    ...claude,
    probe: {
      agentName: 'x',
      models: [],
      modes: [],
      authMethods: [],
      supportsResume: true,
      needsSignIn: true,
      probedAt: 'now',
    },
  };

  describe('updateHarness', () => {
    it('refuses to change a built-in harness, whose launch is fixed', () => {
      const [, failure] = updateHarness(claude, { name: 'Claude', command: 'claude' });

      expect(failure).toEqual(new BuiltInHarnessFailure(CLAUDE_CODE_HARNESS_ID));
    });

    it('changes the command of a command harness, keeps unchanged fields and forgets the old probe', () => {
      const [custom] = createCustomHarness('h1', { name: 'A', command: 'a', description: 'd', env: { X: '1' } });

      const [updated] = updateHarness({ ...custom!, probe: probed.probe! }, { name: 'B', command: 'b', args: ['acp'] });

      expect(updated).toEqual({ ...custom!, name: 'B', launch: { kind: 'command', command: 'b', args: ['acp'] } });
    });

    it('clears the arguments when an update brings none', () => {
      const [custom] = createCustomHarness('h1', { name: 'A', command: 'a', args: ['acp'] });

      const [updated] = updateHarness(custom!, { name: 'A', command: 'a' });

      expect(updated!.launch).toEqual({ kind: 'command', command: 'a', args: [] });
    });

    it('refuses invalid changes', () => {
      const [custom] = createCustomHarness('h1', { name: 'A', command: 'a' });

      const [, failure] = updateHarness(custom!, { name: '', command: 'x' });

      expect(failure).toEqual(new InvalidHarnessFailure('A harness needs a name.'));
    });
  });

  describe('configureEnvironment', () => {
    it('sets the environment of a built-in harness, such as an LLM gateway, and forgets the old probe', () => {
      const [configured] = configureEnvironment(probed, {
        ' ANTHROPIC_BASE_URL ': 'http://localhost:1337',
        ANTHROPIC_API_KEY: 'gateway-key',
      });

      expect(configured).toEqual({
        ...claude,
        env: { ANTHROPIC_BASE_URL: 'http://localhost:1337', ANTHROPIC_API_KEY: 'gateway-key' },
      });
    });

    it('clears the environment', () => {
      const [configured] = configureEnvironment({ ...claude, env: { DEBUG: '1' } }, {});

      expect(configured).toEqual({ ...claude, env: {} });
    });

    it.each(['1ST', 'MY-VAR', ''])('refuses the variable name "%s"', (name) => {
      const [, failure] = configureEnvironment(claude, { [name]: 'x' });

      expect(failure).toEqual(new InvalidHarnessFailure(`"${name}" is not a valid environment variable name.`));
    });
  });

  describe('setCompaction', () => {
    it('keeps a named command without its slash', () => {
      // Act
      const [set] = setCompaction(claude, { mode: 'command', command: ' /squash ' });

      // Assert
      expect(set).toEqual({ ...claude, compaction: { mode: 'command', command: 'squash' } });
    });

    it('keeps compaction turned off', () => {
      // Act
      const [set] = setCompaction(claude, { mode: 'off' });

      // Assert
      expect(set).toEqual({ ...claude, compaction: { mode: 'off' } });
    });

    it('forgets the setting in automatic mode', () => {
      // Act
      const [set] = setCompaction({ ...claude, compaction: { mode: 'off' } }, { mode: 'auto' });

      // Assert
      expect(set).toEqual(claude);
    });

    it.each(['  /  ', 'x'.repeat(101)])('refuses the command %j', (command) => {
      // Act
      const [, failure] = setCompaction(claude, { mode: 'command', command });

      // Assert
      expect(failure).toEqual(new InvalidHarnessFailure('A compact command has 1 to 100 characters.'));
    });
  });

  describe('setTierMap', () => {
    it('maps tiers to models on a built-in harness, trimmed, leaving out empty ones', () => {
      // Act
      const [mapped] = setTierMap(claude, { pro: ' opus ', standard: 'sonnet', lite: '  ' });

      // Assert
      expect(mapped).toEqual({ ...claude, tierMap: { pro: 'opus', standard: 'sonnet' } });
    });

    it('forgets the map when every tier is empty', () => {
      // Act
      const [mapped] = setTierMap({ ...claude, tierMap: { pro: 'opus' } }, {});

      // Assert
      expect(mapped).toEqual(claude);
    });

    it('refuses a model id that is too long', () => {
      // Act
      const [, failure] = setTierMap(claude, { lite: 'x'.repeat(201) });

      // Assert
      expect(failure).toEqual(new InvalidHarnessFailure('A model id has at most 200 characters.'));
    });
  });

  describe('recordProbe', () => {
    it('keeps what a probe found', () => {
      const probe = {
        agentName: 'Claude',
        models: [],
        modes: [],
        authMethods: [],
        supportsResume: true,
        needsSignIn: false,
        probedAt: 'now',
      };

      expect(recordProbe(claude, probe)).toEqual({ ...claude, probe });
    });
  });

  describe('resolveModeId', () => {
    const modes = [
      { id: 'default', name: 'Manual' },
      { id: 'plan', name: 'Plan' },
    ];

    it('returns the mapped mode when the session offers it', () => {
      expect(resolveModeId(claude, 'plan', modes)).toBe('plan');
    });

    it('returns nothing when the session does not offer the mapped mode', () => {
      expect(resolveModeId(claude, 'yolo', modes)).toBeUndefined();
    });

    it('returns nothing when the run mode is not mapped', () => {
      expect(resolveModeId({ ...claude, modeMap: {} }, 'plan', modes)).toBeUndefined();
    });
  });

  describe('splitCommandLine', () => {
    it('splits on spaces and keeps quoted arguments together', () => {
      expect(splitCommandLine(`-y "@scope/agent acp" --flag 'two words'`)).toEqual([
        '-y',
        '@scope/agent acp',
        '--flag',
        'two words',
      ]);
    });

    it('returns nothing for blank text', () => {
      expect(splitCommandLine('   ')).toEqual([]);
    });
  });
});
