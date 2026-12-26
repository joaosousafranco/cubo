import { aHarness } from '../../../test/builders';
import { TestModels } from '../../../test/TestModels';
import { BUILT_IN_HARNESSES, CLAUDE_CODE_HARNESS_ID } from './BuiltInHarnesses';
import { BuiltInHarnessFailure } from './BuiltInHarnessFailure';
import type { Harness } from './Harness';
import { InvalidHarnessFailure } from './InvalidHarnessFailure';

const models = new TestModels();

const claude = BUILT_IN_HARNESSES.find((h) => h.id === CLAUDE_CODE_HARNESS_ID)!;

describe('HarnessRules', () => {
  describe('createCustomHarness', () => {
    it('creates a command harness', () => {
      const [harness] = models.harnessRules.createCustomHarness('h1', {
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
      const [harness] = models.harnessRules.createCustomHarness('h1', { name: 'A', command: 'a' });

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
      [
        { name: 'A', command: 'a', env: { '1BAD': 'x' } },
        '"1BAD" is not a valid environment variable name.',
      ],
    ])('refuses %o', (input, reason) => {
      const [, failure] = models.harnessRules.createCustomHarness('h1', input);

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
      const [, failure] = models.harnessRules.updateHarness(claude, {
        name: 'Claude',
        command: 'claude',
      });

      expect(failure).toEqual(new BuiltInHarnessFailure(CLAUDE_CODE_HARNESS_ID));
    });

    it('changes the command of a command harness, keeps unchanged fields and forgets the old probe', () => {
      const [custom] = models.harnessRules.createCustomHarness('h1', {
        name: 'A',
        command: 'a',
        description: 'd',
        env: { X: '1' },
      });

      const [updated] = models.harnessRules.updateHarness(
        { ...custom!, probe: probed.probe! },
        { name: 'B', command: 'b', args: ['acp'] },
      );

      expect(updated).toEqual({
        ...custom!,
        name: 'B',
        launch: { kind: 'command', command: 'b', args: ['acp'] },
        env: {},
      });
    });

    it('keeps the stored values of a variable left blank while the launch stays the same', () => {
      const [custom] = models.harnessRules.createCustomHarness('h1', {
        name: 'A',
        command: 'a',
        env: { X: '1' },
      });

      const [updated] = models.harnessRules.updateHarness(custom!, {
        name: 'B',
        command: 'a',
        env: { X: '' },
      });

      expect(updated!.env).toEqual({ X: '1' });
    });

    it('drops the stored values when the launch changes, keeping only what is typed', () => {
      const [custom] = models.harnessRules.createCustomHarness('h1', {
        name: 'A',
        command: 'a',
        env: { X: '1', Y: '2' },
      });

      const [updated] = models.harnessRules.updateHarness(custom!, {
        name: 'A',
        command: 'b',
        env: { X: '', Y: 'typed' },
      });

      expect(updated!.env).toEqual({ X: '', Y: 'typed' });
    });

    it('clears the arguments when an update brings none', () => {
      const [custom] = models.harnessRules.createCustomHarness('h1', {
        name: 'A',
        command: 'a',
        args: ['acp'],
      });

      const [updated] = models.harnessRules.updateHarness(custom!, { name: 'A', command: 'a' });

      expect(updated!.launch).toEqual({ kind: 'command', command: 'a', args: [] });
    });

    it('refuses invalid changes', () => {
      const [custom] = models.harnessRules.createCustomHarness('h1', { name: 'A', command: 'a' });

      const [, failure] = models.harnessRules.updateHarness(custom!, { name: '', command: 'x' });

      expect(failure).toEqual(new InvalidHarnessFailure('A harness needs a name.'));
    });
  });

  describe('configureEnvironment', () => {
    it('sets the environment of a built-in harness, such as an LLM gateway, and forgets the old probe', () => {
      const [configured] = models.harnessRules.configureEnvironment(probed, {
        ' ANTHROPIC_BASE_URL ': 'http://localhost:1337',
        ANTHROPIC_API_KEY: 'gateway-key',
      });

      expect(configured).toEqual({
        ...claude,
        env: { ANTHROPIC_BASE_URL: 'http://localhost:1337', ANTHROPIC_API_KEY: 'gateway-key' },
      });
    });

    it('clears the environment', () => {
      const [configured] = models.harnessRules.configureEnvironment(
        { ...claude, env: { DEBUG: '1' } },
        {},
      );

      expect(configured).toEqual({ ...claude, env: {} });
    });

    it.each(['1ST', 'MY-VAR', ''])('refuses the variable name "%s"', (name) => {
      const [, failure] = models.harnessRules.configureEnvironment(claude, { [name]: 'x' });

      expect(failure).toEqual(
        new InvalidHarnessFailure(`"${name}" is not a valid environment variable name.`),
      );
    });

    it.each([
      ['TOKEN: sk-x', 'TOKEN'],
      ['TOKEN=sk-x', 'TOKEN'],
      ['TOKEN sk-x', 'TOKEN'],
      ['1ST:sk-x', '1ST'],
    ])('refuses the variable name "%s" naming only "%s"', (name, shown) => {
      // Act
      const [, failure] = models.harnessRules.configureEnvironment(claude, { [name]: 'x' });

      // Assert
      expect(failure).toEqual(
        new InvalidHarnessFailure(
          `Write "${shown}" alone: a variable's name has no ":", "=" or spaces.`,
        ),
      );
    });
  });

  describe('setCompaction', () => {
    it('keeps a named command without its slash', () => {
      // Act
      const [set] = models.harnessRules.setCompaction(claude, {
        mode: 'command',
        command: ' /squash ',
      });

      // Assert
      expect(set).toEqual({ ...claude, compaction: { mode: 'command', command: 'squash' } });
    });

    it('keeps compaction turned off', () => {
      // Act
      const [set] = models.harnessRules.setCompaction(claude, { mode: 'off' });

      // Assert
      expect(set).toEqual({ ...claude, compaction: { mode: 'off' } });
    });

    it('forgets the setting in automatic mode', () => {
      // Act
      const [set] = models.harnessRules.setCompaction(
        { ...claude, compaction: { mode: 'off' } },
        { mode: 'auto' },
      );

      // Assert
      expect(set).toEqual(claude);
    });

    it.each(['  /  ', 'x'.repeat(101)])('refuses the command %j', (command) => {
      // Act
      const [, failure] = models.harnessRules.setCompaction(claude, { mode: 'command', command });

      // Assert
      expect(failure).toEqual(
        new InvalidHarnessFailure('A compact command has 1 to 100 characters.'),
      );
    });
  });

  describe('setTierMap', () => {
    it('maps tiers to models on a built-in harness, trimmed, leaving out empty ones', () => {
      // Act
      const [mapped] = models.harnessRules.setTierMap(claude, {
        pro: ' opus ',
        standard: 'sonnet',
        lite: '  ',
      });

      // Assert
      expect(mapped).toEqual({ ...claude, tierMap: { pro: 'opus', standard: 'sonnet' } });
    });

    it('forgets the map when every tier is empty', () => {
      // Act
      const [mapped] = models.harnessRules.setTierMap({ ...claude, tierMap: { pro: 'opus' } }, {});

      // Assert
      expect(mapped).toEqual(claude);
    });

    it('refuses a model id that is too long', () => {
      // Act
      const [, failure] = models.harnessRules.setTierMap(claude, { lite: 'x'.repeat(201) });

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

      expect(models.harnessRules.recordProbe(claude, probe)).toEqual({ ...claude, probe });
    });
  });

  describe('resolveModeId', () => {
    const modes = [
      { id: 'default', name: 'Manual' },
      { id: 'plan', name: 'Plan' },
    ];

    it('returns the mapped mode when the session offers it', () => {
      expect(models.harnessRules.resolveModeId(claude, 'plan', modes)).toBe('plan');
    });

    it('returns nothing when the session does not offer the mapped mode', () => {
      expect(models.harnessRules.resolveModeId(claude, 'yolo', modes)).toBeUndefined();
    });

    it('returns nothing when the run mode is not mapped', () => {
      expect(
        models.harnessRules.resolveModeId({ ...claude, modeMap: {} }, 'plan', modes),
      ).toBeUndefined();
    });
  });

  describe('splitCommandLine', () => {
    it('splits on spaces and keeps quoted arguments together', () => {
      expect(
        models.harnessRules.splitCommandLine(`-y "@scope/agent acp" --flag 'two words'`),
      ).toEqual(['-y', '@scope/agent acp', '--flag', 'two words']);
    });

    it('returns nothing for blank text', () => {
      expect(models.harnessRules.splitCommandLine('   ')).toEqual([]);
    });
  });
});

describe('HarnessRules drafts', () => {
  const DRAFT = [
    '---',
    'name: My agent',
    'description: Runs my agent',
    'command: my-agent',
    '---',
    'Notes for the user.',
    '',
    '## Args',
    '--acp',
    '--profile',
    'Work laptop',
    '',
    '## Environment',
    'API_KEY',
    'BASE_URL',
    '',
    '## Modes',
    'plan: read-only',
    'yolo: full',
  ].join('\n');

  describe('happy path', () => {
    it('reads a HARNESS.md as its harness and the names of its environment', () => {
      // Act
      const [draft] = models.harnessRules.parseHarnessDraft(DRAFT);

      // Assert
      expect(draft).toEqual({
        input: {
          name: 'My agent',
          description: 'Runs my agent',
          command: 'my-agent',
          args: ['--acp', '--profile', 'Work laptop'],
          modeMap: { plan: 'read-only', yolo: 'full' },
        },
        envNames: ['API_KEY', 'BASE_URL'],
      });
    });

    it('reads a harness with only its command', () => {
      // Act
      const [draft] = models.harnessRules.parseHarnessDraft('---\nname: A\ncommand: a\n---');

      // Assert
      expect(draft).toEqual({
        input: { name: 'A', description: '', command: 'a', args: [], modeMap: {} },
        envNames: [],
      });
    });

    it('writes a harness as a HARNESS.md with its variables named, never their values, that reads back the same', () => {
      // Arrange
      const harness = aHarness({
        name: 'My agent',
        description: '"Quoted" agent',
        launch: { kind: 'command', command: 'my-agent', args: ['--acp', 'Work laptop'] },
        env: { API_KEY: 's3cret' },
        modeMap: { plan: 'read-only' },
      });

      // Act
      const text = models.harnessRules.harnessText(harness);
      const [draft] = models.harnessRules.parseHarnessDraft(text);

      // Assert
      expect({ secret: text.includes('s3cret'), draft }).toEqual({
        secret: false,
        draft: {
          input: {
            name: 'My agent',
            description: '"Quoted" agent',
            command: 'my-agent',
            args: ['--acp', 'Work laptop'],
            modeMap: { plan: 'read-only' },
          },
          envNames: ['API_KEY'],
        },
      });
    });

    it('reads a HARNESS.md written on Windows, with CRLF line endings and Windows paths', () => {
      // Arrange
      const text = [
        '---',
        'name: My agent',
        'description: Runs my agent',
        'command: C:\\Program Files\\My Agent\\agent.exe',
        '---',
        '## Args',
        '--config',
        'C:\\Users\\me\\agent.json',
        '',
        '## Environment',
        'API_KEY',
        '',
      ].join('\r\n');

      // Act
      const [draft] = models.harnessRules.parseHarnessDraft(text);

      // Assert
      expect(draft).toEqual({
        input: {
          name: 'My agent',
          description: 'Runs my agent',
          command: 'C:\\Program Files\\My Agent\\agent.exe',
          args: ['--config', 'C:\\Users\\me\\agent.json'],
          modeMap: {},
        },
        envNames: ['API_KEY'],
      });
    });

    it('writes a harness started from a Windows path as a HARNESS.md that reads back the same', () => {
      // Arrange
      const harness = aHarness({
        launch: {
          kind: 'command',
          command: 'C:\\Program Files\\My Agent\\agent.exe',
          args: ['--config', 'C:\\Users\\me\\agent.json'],
        },
        env: { API_KEY: 's3cret' },
      });

      // Act
      const [draft] = models.harnessRules.parseHarnessDraft(
        models.harnessRules.harnessText(harness),
      );

      // Assert
      expect({ command: draft?.input.command, args: draft?.input.args }).toEqual({
        command: 'C:\\Program Files\\My Agent\\agent.exe',
        args: ['--config', 'C:\\Users\\me\\agent.json'],
      });
    });

    it('writes a built-in harness with the entry it starts', () => {
      // Act
      const text = models.harnessRules.harnessText(claude);

      // Assert
      expect(text).toContain('command: claude-agent-acp');
    });
  });

  describe('error handling', () => {
    it.each([
      ['A harness', 'A HARNESS.md starts with frontmatter between two --- lines.'],
      [
        DRAFT.replace('command: my-agent\n', ''),
        'A harness needs a command to start its ACP agent.',
      ],
      [DRAFT.replace('name: My agent\n', ''), 'A harness needs a name.'],
      [
        DRAFT.replace('API_KEY\n', 'API_KEY=abc\n'),
        "Write only the variable's name; you type its value when you save.",
      ],
      [DRAFT.replace('BASE_URL', 'API_KEY'), 'API_KEY is named twice.'],
      [
        DRAFT.replace('BASE_URL', 'base-url'),
        'Line 2 under ## Environment is not a valid environment variable name.',
      ],
      [
        DRAFT.replace('API_KEY\n', 'LOCAL_API_KEY: sk-x\n'),
        "Write only the variable's name; you type its value when you save.",
      ],
      [
        DRAFT.replace('API_KEY\n', 'LOCAL_API_KEY sk-x\n'),
        "Write only the variable's name; you type its value when you save.",
      ],
      [
        DRAFT.replace('API_KEY\n', 'sk-live-123\n'),
        'Line 1 under ## Environment is not a valid environment variable name.',
      ],
      [
        DRAFT.replace('yolo: full', 'fast: full'),
        'A mode line is <run mode>: <mode id>, with a run mode of manual, plan, streamlined, yolo.',
      ],
      [
        DRAFT.replace('yolo: full', 'yolo'),
        'A mode line is <run mode>: <mode id>, with a run mode of manual, plan, streamlined, yolo.',
      ],
      [DRAFT.replace('yolo: full', 'plan: full'), 'plan is named twice.'],
      [
        DRAFT.replace('--acp', '--api-key\nabc'),
        'Write the command without the secret; name a variable under ## Environment and type its value when you save.',
      ],
    ])('refuses a draft that is not a harness (%#)', (text, message) => {
      // Act
      const [, failure] = models.harnessRules.parseHarnessDraft(text);

      // Assert
      expect(failure).toEqual(new InvalidHarnessFailure(message));
    });

    const SECRET_IN_COMMAND =
      'Write the command without the secret; name a variable under ## Environment and type its value when you save.';

    it.each([
      [
        'a value under ## Environment',
        DRAFT.replace('API_KEY\n', 'API_KEY=abc\n'),
        "Write only the variable's name; you type its value when you save.",
      ],
      ['a secret flag in its args', DRAFT.replace('--acp', '--api-key\nabc'), SECRET_IN_COMMAND],
      [
        'a secret flag after a Windows path',
        DRAFT.replace('--acp', '--config\nC:\\Users\\me\\agent.json\n--token=abc'),
        SECRET_IN_COMMAND,
      ],
    ])('refuses a CRLF HARNESS.md with %s', (_case, text, message) => {
      // Act
      const [, failure] = models.harnessRules.parseHarnessDraft(text.replace(/\n/g, '\r\n'));

      // Assert
      expect(failure).toEqual(new InvalidHarnessFailure(message));
    });

    it('refuses a secret flag and its value written on one line of ## Args', () => {
      // Act
      const [, failure] = models.harnessRules.parseHarnessDraft(
        DRAFT.replace('--acp', '--api-key sk-live-abc'),
      );

      // Assert
      expect(failure).toEqual(new InvalidHarnessFailure(SECRET_IN_COMMAND));
    });

    it('reads a HARNESS.md saved with a UTF-8 byte order mark, as Windows editors write it', () => {
      // Act
      const [draft, failure] = models.harnessRules.parseHarnessDraft(`﻿${DRAFT}`);

      // Assert
      expect({ failure, name: draft?.input.name }).toEqual({
        failure: undefined,
        name: 'My agent',
      });
    });
  });

  describe('secrets in a harness', () => {
    it.each([
      [['--acp'], false],
      [['--token=abc'], true],
      [['--url', 'https://u:p@h'], true],
    ])(
      'says whether a harness started with %j carries a secret in its command',
      (args, carries) => {
        // Act
        const found = models.harnessRules.carriesSecret(
          aHarness({ launch: { kind: 'command', command: 'agent', args } }),
        );

        // Assert
        expect(found).toBe(carries);
      },
    );

    it('carries no secret in a built-in harness', () => {
      // Act
      const found = models.harnessRules.carriesSecret(claude);

      // Assert
      expect(found).toBe(false);
    });

    it.each([
      [{ command: 'fake-agent', args: [] }, false],
      [{ command: 'other-agent', args: [] }, true],
      [{ command: 'fake-agent', args: ['--debug'] }, true],
      [{ command: 'fake-agent' }, false],
      [{ command: 'fake-agent', args: ['--acp'] }, false, ['--acp']],
      [{ command: 'fake-agent', args: ['--debug'] }, true, ['--acp']],
    ])('says whether a change %j starts another program', (launch, relaunches, args = []) => {
      // Arrange
      const harness = aHarness({ launch: { kind: 'command', command: 'fake-agent', args } });

      // Act
      const found = models.harnessRules.relaunches(harness, { name: 'Fake', ...launch });

      // Assert
      expect(found).toBe(relaunches);
    });

    it('says a built-in harness always starts another program when it changes', () => {
      // Act
      const found = models.harnessRules.relaunches(claude, { name: 'Claude', command: 'x' });

      // Assert
      expect(found).toBe(true);
    });
  });
});
