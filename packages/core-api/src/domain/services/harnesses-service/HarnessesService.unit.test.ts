import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

import { aHarness, anAnyHarnessAgentType } from '../../../../test/builders';
import { testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { BUILT_IN_HARNESSES } from '../../models/BuiltInHarnesses';
import { BuiltInHarnessFailure } from '../../models/BuiltInHarnessFailure';
import { HarnessAuthenticationFailure } from '../../models/HarnessAuthenticationFailure';
import { HarnessInUseFailure } from '../../models/HarnessInUseFailure';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
import { HarnessUnavailableFailure } from '../../models/HarnessUnavailableFailure';
import { InvalidHarnessFailure } from '../../models/InvalidHarnessFailure';
import { StorageFailure } from '../../models/StorageFailure';

const STORAGE = new StorageFailure('disk full');
const INPUT = { name: 'Goose dev', command: 'goose', args: ['acp'] };
const PROBE = {
  agentName: 'Fake agent',
  agentVersion: '1.0.0',
  models: [],
  modes: [],
  authMethods: [],
  supportsResume: true,
  needsSignIn: false,
  probedAt: TEST_NOW,
};

describe('HarnessesService', () => {
  describe('happy path', () => {
    it('creates a custom harness', async () => {
      const office = testOffice();

      const [harness] = await office.harnessesService.create(INPUT);
      const [all] = await office.harnessesService.list();

      expect(harness).toEqual({
        id: 'custom-harness-1',
        name: 'Goose dev',
        description: '',
        launch: { kind: 'command', command: 'goose', args: ['acp'] },
        env: {},
        modeMap: {},
        builtIn: false,
      });
      expect(all).toEqual([aHarness(), harness]);
    });

    it('updates a harness', async () => {
      const office = testOffice();

      const [harness] = await office.harnessesService.update('harness-1', {
        ...INPUT,
        name: 'Renamed',
      });

      expect(harness).toEqual({
        ...aHarness(),
        name: 'Renamed',
        launch: { kind: 'command', command: 'goose', args: ['acp'] },
      });
    });

    it('sets the environment of a built-in harness, such as an LLM gateway for Claude Code', async () => {
      const office = testOffice({ harnesses: [{ ...BUILT_IN_HARNESSES[0]!, probe: PROBE }] });
      const env = { ANTHROPIC_BASE_URL: 'http://localhost:1337', ANTHROPIC_API_KEY: 'gateway-key' };

      const [harness] = await office.harnessesService.setEnvironment('claude-code', env);

      expect(harness).toEqual({ ...BUILT_IN_HARNESSES[0]!, env });
      expect(office.harnesses.find('claude-code')).toEqual(harness);
      expect(office.events.ofType('office.changed')).toHaveLength(1);
    });

    it('keeps the stored value of a variable sent with no value, sets a new one empty, and drops one left out', async () => {
      // Arrange
      const office = testOffice({
        harnesses: [aHarness({ env: { API_KEY: 'stored', OLD: 'gone', BASE_URL: 'http://a' } })],
      });

      // Act
      const [harness] = await office.harnessesService.setEnvironment('harness-1', {
        API_KEY: '',
        BASE_URL: 'http://b',
        FRESH: '',
      });

      // Assert
      expect(harness?.env).toEqual({ API_KEY: 'stored', BASE_URL: 'http://b', FRESH: '' });
    });

    it('keeps the stored value of a variable an update sends with no value', async () => {
      // Arrange
      const office = testOffice({
        harnesses: [
          aHarness({
            launch: { kind: 'command', command: INPUT.command, args: INPUT.args },
            env: { API_KEY: 'stored' },
          }),
        ],
      });

      // Act
      const [harness] = await office.harnessesService.update('harness-1', {
        ...INPUT,
        env: { API_KEY: '', NEW: 'x' },
      });

      // Assert
      expect(harness?.env).toEqual({ API_KEY: 'stored', NEW: 'x' });
    });

    it('drops the stored values of a harness an update points at another program', async () => {
      // Arrange
      const office = testOffice({ harnesses: [aHarness({ env: { API_KEY: 'stored' } })] });

      // Act
      const [harness] = await office.harnessesService.update('harness-1', {
        ...INPUT,
        env: { API_KEY: '' },
      });

      // Assert
      expect(harness?.env).toEqual({ API_KEY: '' });
    });

    it('maps tiers to models on a built-in harness, and refuses a bad map or an unknown harness', async () => {
      // Arrange
      const office = testOffice({ harnesses: [BUILT_IN_HARNESSES[0]!] });

      // Act
      const [harness] = await office.harnessesService.setTierMap('claude-code', { pro: 'opus' });
      const [, invalid] = await office.harnessesService.setTierMap('claude-code', {
        pro: 'x'.repeat(201),
      });
      const [, missing] = await office.harnessesService.setTierMap('nope', {});

      // Assert
      expect({ stored: office.harnesses.find('claude-code'), invalid, missing }).toEqual({
        stored: { ...BUILT_IN_HARNESSES[0]!, tierMap: { pro: 'opus' } },
        invalid: new InvalidHarnessFailure('A model id has at most 200 characters.'),
        missing: new HarnessNotFoundFailure('nope'),
      });
      expect(harness).toEqual(office.harnesses.find('claude-code'));
    });

    it('keeps how a harness compacts', async () => {
      // Arrange
      const office = testOffice({ harnesses: [BUILT_IN_HARNESSES[0]!] });

      // Act
      const [harness] = await office.harnessesService.setCompaction('claude-code', {
        mode: 'command',
        command: '/squash',
      });
      const [, invalid] = await office.harnessesService.setCompaction('claude-code', {
        mode: 'command',
        command: ' ',
      });
      const [, missing] = await office.harnessesService.setCompaction('nope', { mode: 'off' });

      // Assert
      expect({ stored: office.harnesses.find('claude-code'), invalid, missing }).toEqual({
        stored: { ...BUILT_IN_HARNESSES[0]!, compaction: { mode: 'command', command: 'squash' } },
        invalid: new InvalidHarnessFailure('A compact command has 1 to 100 characters.'),
        missing: new HarnessNotFoundFailure('nope'),
      });
      expect(harness).toEqual(office.harnesses.find('claude-code'));
    });

    it('probes a harness and keeps what it learned', async () => {
      const office = testOffice();

      const [harness] = await office.harnessesService.probe('harness-1');

      expect(harness).toEqual({ ...aHarness(), probe: PROBE });
      expect(office.harnesses.find('harness-1')).toEqual(harness);
    });

    it('signs in to a harness and probes it again', async () => {
      const office = testOffice();

      const [harness] = await office.harnessesService.authenticate('harness-1', 'claude-login');

      expect(office.runtime.authenticated).toEqual(['harness-1:claude-login']);
      expect(harness!.probe).toEqual(PROBE);
    });

    it('removes a custom harness no agent type uses', async () => {
      const office = testOffice({ agentTypes: [] });

      const [, failure] = await office.harnessesService.remove('harness-1');

      expect(failure).toBeUndefined();
      expect(office.harnesses.all()).toEqual([]);
      expect(office.events.ofType('office.changed')).toHaveLength(1);
    });
  });

  describe('error handling', () => {
    it('refuses an invalid harness', async () => {
      const office = testOffice();

      const [, created] = await office.harnessesService.create({ ...INPUT, command: ' ' });
      const [, updated] = await office.harnessesService.update('harness-1', { ...INPUT, name: '' });

      expect(created).toEqual(
        new InvalidHarnessFailure('A harness needs a command to start its ACP agent.'),
      );
      expect(updated).toEqual(new InvalidHarnessFailure('A harness needs a name.'));
    });

    it('refuses an invalid environment variable name', async () => {
      const office = testOffice();

      const [, failure] = await office.harnessesService.setEnvironment('harness-1', {
        'NOT-OK': '1',
      });

      expect(failure).toEqual(
        new InvalidHarnessFailure('"NOT-OK" is not a valid environment variable name.'),
      );
    });

    it('refuses the environment of a harness the office does not have', async () => {
      // Arrange
      const office = testOffice();

      // Act
      const [, failure] = await office.harnessesService.setEnvironment('gone', { API_KEY: '1' });

      // Assert
      expect(failure).toEqual(new HarnessNotFoundFailure('gone'));
    });

    it('refuses to change the launch of a built-in harness', async () => {
      const office = testOffice({ harnesses: [BUILT_IN_HARNESSES[0]!] });

      const [, failure] = await office.harnessesService.update('claude-code', INPUT);

      expect(failure).toEqual(new BuiltInHarnessFailure('claude-code'));
    });

    it('refuses to remove a built-in harness or one in use', async () => {
      const office = testOffice({ harnesses: [aHarness(), BUILT_IN_HARNESSES[0]!] });

      const [, builtIn] = await office.harnessesService.remove('claude-code');
      const [, inUse] = await office.harnessesService.remove('harness-1');

      expect(builtIn).toEqual(new BuiltInHarnessFailure('claude-code'));
      expect(inUse).toEqual(new HarnessInUseFailure('harness-1', 1));
    });

    it('counts a type on any harness as using the office’s harness', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [anAnyHarnessAgentType()],
        settings: { officeHarnessId: 'harness-1' },
      });

      // Act
      const [, failure] = await office.harnessesService.remove('harness-1');

      // Assert
      expect(failure).toEqual(new HarnessInUseFailure('harness-1', 1));
    });

    it.each(['update', 'remove', 'probe', 'authenticate'] as const)(
      'refuses to %s an unknown harness',
      async (action) => {
        const office = testOffice();

        const [, failure] =
          action === 'update'
            ? await office.harnessesService.update('nope', INPUT)
            : action === 'authenticate'
              ? await office.harnessesService.authenticate('nope', 'x')
              : await office.harnessesService[action]('nope');

        expect(failure).toEqual(new HarnessNotFoundFailure('nope'));
      },
    );

    it('reports a harness that cannot start when probing or signing in', async () => {
      const office = testOffice();
      const unavailable = new HarnessUnavailableFailure('harness-1', 'spawn fake-agent ENOENT');
      office.runtime.probeResult = Fail(unavailable);
      office.runtime.authenticate = async () => Fail(unavailable);

      const [, probe] = await office.harnessesService.probe('harness-1');
      const [, auth] = await office.harnessesService.authenticate('harness-1', 'x');

      expect(probe).toEqual(unavailable);
      expect(auth).toEqual(unavailable);
    });

    it.each([
      ['harnesses', 'get'],
      ['harnesses', 'save'],
      ['agentTypes', 'list'],
      ['harnesses', 'remove'],
    ] as const)('reports a storage failure from %s.%s', async (repository, operation) => {
      const office = testOffice({ agentTypes: [] });
      office[repository].failOn(operation, STORAGE);

      const [, failure] =
        operation === 'save'
          ? await office.harnessesService.create(INPUT)
          : await office.harnessesService.remove('harness-1');

      expect(failure).toEqual(STORAGE);
    });
  });

  describe('signing in and out', () => {
    const SIGNED_IN = {
      state: 'signedIn',
      accounts: [{ label: 'Plan', name: 'Ada', active: true }],
      canSignOut: true,
    } as const;

    it('says who each harness is signed in as, and why it could not ask one', async () => {
      // Arrange
      const office = testOffice({
        harnesses: [
          aHarness({ probe: PROBE }),
          aHarness({ id: 'h2', probe: PROBE }),
          aHarness({ id: 'never' }),
        ],
      });
      office.runtime.signIns['harness-1'] = Ok(SIGNED_IN);
      office.runtime.signIns.h2 = Fail(new HarnessUnavailableFailure('h2', 'spawn h2 ENOENT'));

      // Act
      const [views] = await office.harnessesService.signIns();

      // Assert
      expect(views).toEqual([
        { harnessId: 'harness-1', ...SIGNED_IN },
        {
          harnessId: 'h2',
          state: 'unknown',
          accounts: [],
          canSignOut: false,
          problem: 'spawn h2 ENOENT',
        },
      ]);
    });

    it('signs a harness out and probes it again', async () => {
      // Arrange
      const office = testOffice();

      // Act
      const [harness] = await office.harnessesService.signOut('harness-1');

      // Assert
      expect({ signedOut: office.runtime.signedOut, probe: harness?.probe }).toEqual({
        signedOut: ['harness-1'],
        probe: PROBE,
      });
    });

    it('signs out of every harness that is signed in and can sign out', async () => {
      // Arrange
      const office = testOffice({
        harnesses: [
          aHarness({ probe: PROBE }),
          aHarness({ id: 'h2', probe: PROBE }),
          aHarness({ id: 'h3', probe: PROBE }),
          aHarness({ id: 'h4', probe: PROBE }),
          aHarness({ id: 'never' }),
        ],
      });
      office.runtime.signIns['harness-1'] = Ok(SIGNED_IN);
      office.runtime.signIns.h2 = Ok({ ...SIGNED_IN, canSignOut: false });
      office.runtime.signIns.h3 = Fail(new HarnessUnavailableFailure('h3', 'gone'));
      office.runtime.signIns.h4 = Ok(SIGNED_IN);
      office.runtime.signIns.never = Ok(SIGNED_IN);
      const signOut = office.runtime.signOut.bind(office.runtime);
      office.runtime.signOut = async (harness) =>
        harness.id === 'h4' ? Fail(new HarnessAuthenticationFailure('h4', 'no')) : signOut(harness);

      // Act
      const [report] = await office.harnessesService.signOutEverywhere();

      // Assert
      expect(report).toEqual({ signedOut: ['harness-1'], failed: ['h4'] });
    });

    it('refuses an unknown harness, and reports what the runtime and storage could not do', async () => {
      // Arrange
      const office = testOffice();
      office.runtime.signOutFailure = new HarnessAuthenticationFailure(
        'harness-1',
        'Cannot sign out.',
      );
      const failed = testOffice();
      failed.harnesses.failOn('list', STORAGE);

      // Act
      const [, listed] = await failed.harnessesService.signIns();
      const [, unknownSignOut] = await office.harnessesService.signOut('nope');
      const [, refused] = await office.harnessesService.signOut('harness-1');
      const [, storage] = await failed.harnessesService.signOutEverywhere();

      // Assert
      expect({ listed, unknownSignOut, refused, storage }).toEqual({
        listed: STORAGE,
        unknownSignOut: new HarnessNotFoundFailure('nope'),
        refused: new HarnessAuthenticationFailure('harness-1', 'Cannot sign out.'),
        storage: STORAGE,
      });
    });
  });
});
