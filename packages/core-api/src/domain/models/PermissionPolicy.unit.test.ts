import type { ToolKind } from '@cubo/contract/kernel/AgentActivity';
import { type ActionKind, type AutonomyLevel, PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import type { RunMode } from '@cubo/contract/kernel/RunMode';
import { TestModels } from '../../../test/TestModels';

import type { PermissionDecision, PermissionPolicy } from './PermissionPolicy';
import type { PermissionOption, PermissionRequest } from './Task';

const models = new TestModels();

const OPTIONS: PermissionOption[] = [
  { id: 'always', name: 'Always allow', kind: 'allow_always' },
  { id: 'once', name: 'Allow', kind: 'allow_once' },
  { id: 'no', name: 'Reject', kind: 'reject_once' },
];

function request(toolKind: ToolKind | undefined, options = OPTIONS): PermissionRequest {
  return {
    id: 'p',
    title: 'Do it',
    options,
    requestedAt: '2026-12-11T10:00:00.000Z',
    ...(toolKind ? { toolKind } : {}),
  };
}

describe('PermissionPolicy', () => {
  describe('actionKindOf', () => {
    it.each<[ToolKind | undefined, string, ActionKind | 'plan']>([
      ['read', 'Read file', 'read'],
      ['search', 'Grep', 'read'],
      ['fetch', 'Fetch a page', 'network'],
      ['edit', 'Edit src/a.ts', 'edit'],
      ['delete', 'Delete a.ts', 'delete'],
      ['move', 'Move a.ts', 'delete'],
      ['execute', 'gh pr create --fill', 'pullRequest'],
      ['execute', 'git commit -m "fix"', 'commit'],
      ['execute', 'git -C . push origin feature', 'commit'],
      ['execute', 'git --git-dir x push', 'commit'],
      ['execute', 'git --work-tree ../w --namespace n commit -m fix', 'commit'],
      ['execute', 'git --no-pager -c a=b --config-env k=V push', 'commit'],
      ['execute', 'git --git-dir=x push', 'commit'],
      ['execute', 'npm install zod', 'network'],
      ['execute', 'curl https://example.com', 'network'],
      ['execute', 'rm -r dist', 'delete'],
      ['execute', 'npm test', 'run'],
      [undefined, 'mcp: schedule_round', 'schedule'],
      ['other', 'mcp: rules_add', 'shape'],
      [undefined, 'Something else', 'run'],
    ])('puts a %s request titled "%s" on the %s row', (toolKind, title, expected) => {
      // Arrange
      const asked = { ...request(toolKind), title };

      // Act
      const kind = models.permissionPolicy.actionKindOf(asked, false);

      // Assert
      expect(kind).toBe(expected);
    });

    it('puts a request the office marks as acting outside on the outside row, whatever its tool kind', () => {
      // Arrange
      const asked: PermissionRequest = { ...request('fetch'), actionKind: 'outside' };

      // Act
      const kind = models.permissionPolicy.actionKindOf(asked, false);

      // Assert
      expect(kind).toBe('outside');
    });

    it('decides a marked request by the stricter of the network and outside rows under the presets', () => {
      // Arrange
      const asked: PermissionRequest = { ...request('fetch'), actionKind: 'outside' };

      // Act
      const decisions = (['careful', 'balanced', 'autopilot'] as const).map((preset) =>
        models.permissionPolicy.dialDecision(
          { levels: PRESET_LEVELS[preset], planFirst: false },
          asked,
        ),
      );

      // Assert
      expect(decisions.map((d) => [d.kind, d.level])).toEqual([
        ['outside', 'ask'],
        ['outside', 'ask'],
        ['outside', 'tell'],
      ]);
    });

    it.each<[AutonomyLevel, AutonomyLevel, AutonomyLevel]>([
      ['ask', 'go', 'ask'],
      ['go', 'ask', 'ask'],
      ['tell', 'go', 'tell'],
      ['go', 'tell', 'tell'],
      ['go', 'go', 'go'],
    ])(
      'on a custom dial with outside %s and network %s, a marked request is %s',
      (outside, network, expected) => {
        // Arrange
        const asked: PermissionRequest = { ...request('fetch'), actionKind: 'outside' };
        const levels = { ...PRESET_LEVELS.autopilot, outside, network };

        // Act
        const decision = models.permissionPolicy.dialDecision({ levels, planFirst: false }, asked);

        // Assert
        expect(decision.level).toBe(expected);
      },
    );

    it('does not apply the stricter rule to a request the office has not marked', () => {
      // Arrange
      const asked = request('other');
      const levels = {
        ...PRESET_LEVELS.autopilot,
        outside: 'ask' as const,
        network: 'go' as const,
      };

      // Act
      const decision = models.permissionPolicy.dialDecision({ levels, planFirst: false }, asked);

      // Assert
      expect(decision.kind).toBe('run');
    });

    it('treats leaving plan mode as approving the plan only when the task shows its plan first', () => {
      // Arrange
      const leaving = request('switch_mode');

      // Act
      const kinds = [
        models.permissionPolicy.actionKindOf(leaving, true),
        models.permissionPolicy.actionKindOf(leaving, false),
      ];

      // Assert
      expect(kinds).toEqual(['plan', 'read']);
    });
  });

  describe('autonomyOf', () => {
    it('uses the levels a task was given, else the preset its run mode names', () => {
      // Arrange
      const own = { runMode: 'manual' as const, levels: PRESET_LEVELS.autopilot, planFirst: false };

      // Act
      const dials = [
        models.permissionPolicy.autonomyOf(own),
        models.permissionPolicy.autonomyOf({ runMode: 'streamlined' }),
        models.permissionPolicy.autonomyOf({ runMode: 'plan' }),
      ];

      // Assert
      expect(dials).toEqual([
        { levels: PRESET_LEVELS.autopilot, planFirst: false },
        { levels: PRESET_LEVELS.balanced, planFirst: false },
        { levels: PRESET_LEVELS.careful, planFirst: true },
      ]);
    });
  });

  describe('held to careful mode by an event trigger', () => {
    const watching = {
      repeat: {
        instruction: 'Watch',
        everySeconds: 600,
        paused: false,
        runs: 0,
        quietRuns: 0,
        onEvent: { sourceId: 's1', types: ['issue.opened'] },
      },
    };
    const carefulPin = models.permissionPolicy.pinOf(watching, () => undefined);

    it('asks for a run, an edit and a network call on autopilot, and lets a read go', () => {
      // Arrange & Act
      const { levels } = models.permissionPolicy.autonomyOf({ runMode: 'yolo' }, carefulPin);

      // Assert
      expect({ pin: carefulPin, levels }).toEqual({
        pin: 'careful',
        levels: PRESET_LEVELS.careful,
      });
    });

    it('asks even when the task has its own dial whose run row says go', () => {
      // Arrange
      const custom = {
        ...PRESET_LEVELS.autopilot,
        run: 'go',
        network: 'tell',
        read: 'tell',
      } as const;

      // Act
      const { levels } = models.permissionPolicy.autonomyOf(
        { runMode: 'manual', levels: custom },
        carefulPin,
      );

      // Assert
      expect(levels).toEqual({ ...PRESET_LEVELS.careful, read: 'tell' });
    });

    it('keeps a row the task has stricter than careful, and plan-first as the task has it', () => {
      // Arrange
      const strict = { ...PRESET_LEVELS.careful, read: 'ask' } as const;

      // Act
      const autonomy = models.permissionPolicy.autonomyOf(
        { runMode: 'manual', levels: strict, planFirst: true },
        carefulPin,
      );

      // Assert
      expect(autonomy).toEqual({ levels: strict, planFirst: true });
    });

    it('leaves the dial as the task has it when it is free', () => {
      // Arrange & Act
      const free = models.permissionPolicy.autonomyOf({ runMode: 'yolo' }, 'free');

      // Assert
      expect(free.levels).toEqual(PRESET_LEVELS.autopilot);
    });

    it('asks for everything when the pin cannot be read, reads too', () => {
      // Arrange
      const unreadable = models.permissionPolicy.pinOf({ parentTaskId: 'gone' }, () => undefined);

      // Act
      const { levels } = models.permissionPolicy.autonomyOf({ runMode: 'yolo' }, unreadable);

      // Assert
      expect(Object.values(levels)).toEqual(Array(10).fill('ask'));
    });

    const REACHING_TOOLS = [
      'web_open',
      'web_go',
      'web_read',
      'web_snapshot',
      'web_click',
      'web_type',
      'web_select',
      'web_hover',
      'web_press',
      'web_find',
      'web_eval',
      'web_screenshot',
      'web_tabs',
      'web_wait_for',
      'web_close',
      'terminal_open',
      'terminal_run',
      'terminal_send_keys',
      'terminal_read',
      'terminal_list',
      'terminal_close',
      'connection_call',
      'connections_list',
      'browser_run_tests',
      'scripts_propose',
      'tools_propose',
    ];

    const ANNOUNCED: (ToolKind | undefined)[] = [undefined, 'other', 'fetch', 'execute'];

    it.each(
      REACHING_TOOLS.flatMap((tool) =>
        ANNOUNCED.map((kind): [string, ToolKind | undefined] => [tool, kind]),
      ),
    )(
      'still asks for the office tool %s announced as %s, and no standing rule covers it',
      (tool, kind) => {
        // Arrange
        const asked: PermissionRequest = { ...request(kind), title: `cubo: ${tool}` };
        const { levels } = models.permissionPolicy.autonomyOf({ runMode: 'yolo' }, carefulPin);

        // Act
        const decision = models.permissionPolicy.dialDecision({ levels, planFirst: false }, asked);
        const covered = models.permissionPolicy.standingCovers(carefulPin, asked);

        // Assert
        expect({ level: decision.level, covered }).toEqual({ level: 'ask', covered: false });
      },
    );

    it('asks for a connection call the office raises itself, which it puts on the outside row', () => {
      // Arrange
      const asked: PermissionRequest = {
        ...request('fetch'),
        title: 'Tracker: createIssue',
        actionKind: 'outside',
      };
      const { levels } = models.permissionPolicy.autonomyOf({ runMode: 'yolo' }, carefulPin);

      // Act
      const decision = models.permissionPolicy.dialDecision({ levels, planFirst: false }, asked);

      // Assert
      expect(decision.level).toBe('ask');
    });

    it.each([
      ['free', 'execute', true],
      ['free', 'edit', true],
      ['careful', 'read', true],
      ['careful', 'search', true],
      ['careful', 'execute', false],
      ['careful', 'edit', false],
      ['unreadable', 'read', false],
      ['careful', 'switch_mode', false],
      ['free', 'switch_mode', true],
    ] as const)(
      'lets a standing rule stand in for a %s task’s dial on a %s request: %s',
      (pin, kind, covers) => {
        // Arrange & Act
        const result = models.permissionPolicy.standingCovers(pin, request(kind));

        // Assert
        expect(result).toBe(covers);
      },
    );
  });

  describe('git told something before its verb', () => {
    it.each<[string, ActionKind]>([
      ['git -C x clean -fd', 'delete'],
      ['git -C x reset --hard', 'delete'],
      ['git -C x clone https://example.com/a.git', 'network'],
      ['git --no-pager -C x pull', 'network'],
      ['git -C "my dir" clean -fd', 'delete'],
      ["git -C 'my dir' clone https://example.com/a.git", 'network'],
      ['git -C my\\ dir clean', 'delete'],
      ['git --git-dir "a b/.git" fetch', 'network'],
      ['git --git-dir="a b/.git" fetch', 'network'],
      ['git -c user.name="A B" commit -m x', 'commit'],
      ['git -C "a \\"b\\" c" push', 'commit'],
      ['bash -c "git -C x clean"', 'delete'],
      ['git -C x status', 'run'],
      ['git -C "clean" status', 'run'],
    ])('reads %s as without the option, on the %s row', (title, expected) => {
      // Arrange
      const asked = { ...request('execute'), title };

      // Act
      const kind = models.permissionPolicy.actionKindOf(asked, false);

      // Assert
      expect(kind).toBe(expected);
    });

    it.each<[readonly string[], ActionKind]>([
      [['git', '-C', 'my dir', 'clean'], 'delete'],
      [['git', '-C', 'my "dir"', 'clone', 'u'], 'network'],
      [['git', '-c', 'user.name=A B', 'push'], 'commit'],
    ])('reads %j, its words apart, on the %s row', (words, expected) => {
      // Arrange
      const asked = { ...request('execute'), title: 'Run command', commandParts: [words] };

      // Act
      const kind = models.permissionPolicy.actionKindOf(asked, false);

      // Assert
      expect(kind).toBe(expected);
    });
  });

  describe('a line that reads as more than one row', () => {
    const dialOf = (given: Partial<Record<ActionKind, AutonomyLevel>>) => ({
      levels: { ...PRESET_LEVELS.autopilot, run: 'go' as const, ...given },
      planFirst: false,
    });

    it.each<[string, ActionKind, ActionKind]>([
      ['git commit -m x && curl https://example.com', 'network', 'commit'],
      ['git push; rm -r dist', 'delete', 'commit'],
      ['git -C "a b" commit -m x; rm -r y', 'delete', 'commit'],
      ['git -C x pull && rm y', 'delete', 'network'],
      ['git -C x pull; bash -c "cd z; rm -r y"', 'delete', 'network'],
      ['gh pr create; npm install', 'network', 'pullRequest'],
    ])('asks for %s where only the %s row asks', (title, asking, named) => {
      // Arrange
      const asked = { ...request('execute'), title };

      // Act
      const dial = models.permissionPolicy.dialDecision(dialOf({ [asking]: 'ask' }), asked);

      // Assert
      expect(dial).toEqual({ kind: named, level: 'ask' });
    });

    it('does not count what a quoted message only says', () => {
      // Arrange
      const asked = { ...request('execute'), title: 'git commit -m "drop the rm step"' };

      // Act
      const dial = models.permissionPolicy.dialDecision(dialOf({ delete: 'ask' }), asked);

      // Assert
      expect({ kind: dial.kind, level: dial.level }).toEqual({
        kind: 'commit',
        level: PRESET_LEVELS.autopilot.commit,
      });
    });
  });

  describe('git read word by word', () => {
    it.each<[string, ActionKind]>([
      ['git pull', 'network'],
      ['git clean -fd', 'delete'],
      ['cd x;git push', 'commit'],
      ['(git push)', 'commit'],
      ['git\npush', 'commit'],
      ['git -c clean status', 'delete'],
      ['git -c a=b push', 'commit'],
      ['git -c -x push', 'commit'],
      ['git status push', 'run'],
      ['git reset --soft HEAD', 'run'],
      ['mygit push', 'run'],
      [`${'-git '.repeat(50)}push`, 'commit'],
    ])('reads %j on the %s row', (title, expected) => {
      // Arrange
      const asked = { ...request('execute'), title };

      // Act
      const kind = models.permissionPolicy.actionKindOf(asked, false);

      // Assert
      expect(kind).toBe(expected);
    });

    it.each<[readonly string[]]>([
      [['git', '-C', '/my dir', 'push']],
      [['git', '--work-tree=/a b', 'push']],
      [['git', '-C', 'C:\\my dir\\', 'push']],
      [['git', '-c', 'user.name=A\nB', 'push']],
    ])('reads %j, a value with a space in it, on the commit row', (words) => {
      // Arrange
      const asked = { ...request('execute'), title: 'Run command', commandParts: [words] };

      // Act
      const kind = models.permissionPolicy.actionKindOf(asked, false);

      // Assert
      expect(kind).toBe('commit');
    });
  });

  describe('a command given in parts', () => {
    const dialOf = (given: Partial<Record<ActionKind, AutonomyLevel>>) => ({
      levels: { ...PRESET_LEVELS.careful, ...given },
      planFirst: false,
    });
    const inParts = (parts: readonly (readonly string[])[], title = 'Run command') => ({
      ...request('execute'),
      title,
      commandParts: parts,
    });

    it.each<[readonly string[], ActionKind]>([
      [['git', 'push'], 'commit'],
      [['gh', 'pr', 'create'], 'pullRequest'],
      [['npm', 'install'], 'network'],
      [['rm', '-r', 'dist'], 'delete'],
      [['ls', '-l'], 'run'],
    ])('reads %j as the same command in one line, on the %s row', (words, expected) => {
      // Arrange
      const asked = inParts([words]);

      // Act
      const kind = models.permissionPolicy.actionKindOf(asked, false);

      // Assert
      expect(kind).toBe(expected);
    });

    it.each<[string, Partial<Record<ActionKind, AutonomyLevel>>, string, string[], ActionKind]>([
      [
        'the parts’ row asks',
        { run: 'go', commit: 'ask' },
        'Run command',
        ['git', 'push'],
        'commit',
      ],
      [
        'the title’s row asks',
        { run: 'ask', commit: 'go' },
        'Run command',
        ['git', 'push'],
        'commit',
      ],
      [
        'the title’s row is stricter',
        { delete: 'ask', network: 'go' },
        'rm a',
        ['curl', 'x'],
        'network',
      ],
      [
        'the parts’ row is stricter',
        { delete: 'go', network: 'ask' },
        'rm a',
        ['curl', 'x'],
        'network',
      ],
    ])('asks where %s', (_case, levels, title, words, kind) => {
      // Arrange
      const asked = inParts([words], title);

      // Act
      const dial = models.permissionPolicy.dialDecision(dialOf(levels), asked);

      // Assert
      expect(dial).toEqual({ kind, level: 'ask' });
    });

    it('does not ask more for a form that names no kind', () => {
      // Arrange
      const asked = inParts([['git push']], 'git push');

      // Act
      const dial = models.permissionPolicy.dialDecision(
        dialOf({ run: 'ask', commit: 'go' }),
        asked,
      );

      // Assert
      expect({ kind: dial.kind, level: dial.level }).toEqual({ kind: 'commit', level: 'go' });
    });

    it('reads the lines a Windows shell would run', () => {
      // Arrange
      const asked = { ...inParts([['g^it', 'push']]), caretless: ['git push'] };

      // Act
      const kind = models.permissionPolicy.actionKindOf(asked, false);

      // Assert
      expect(kind).toBe('commit');
    });

    it('leaves a request that runs nothing on the row of its kind', () => {
      // Arrange
      const asked = { ...inParts([['git', 'push']]), toolKind: 'edit' as const };

      // Act
      const kind = models.permissionPolicy.actionKindOf(asked, false);

      // Assert
      expect(kind).toBe('edit');
    });
  });

  describe('dialDecision', () => {
    it.each<[RunMode, ToolKind | undefined, string, string | undefined, AutonomyLevel]>([
      ['manual', 'read', 'Read', 'once', 'go'],
      ['manual', 'edit', 'Edit', undefined, 'ask'],
      ['streamlined', 'edit', 'Edit', 'once', 'go'],
      ['streamlined', 'execute', 'git commit -m x', 'once', 'tell'],
      ['streamlined', 'execute', 'npm install', undefined, 'ask'],
      ['yolo', 'execute', 'npm install', 'once', 'tell'],
      ['yolo', 'other', 'rules_add', undefined, 'ask'],
    ])(
      'in %s mode a %s request "%s" is answered %s, at level %s',
      (runMode, toolKind, title, optionId, level) => {
        // Arrange
        const asked = { ...request(toolKind), title };

        // Act
        const dial = models.permissionPolicy.dialDecision(
          models.permissionPolicy.autonomyOf({ runMode }),
          asked,
        );

        // Assert
        expect({ decision: dial.decision, level: dial.level }).toEqual({
          decision: optionId ? { outcome: 'selected', optionId } : undefined,
          level,
        });
      },
    );

    it('always asks before a plan is carried out', () => {
      // Arrange
      const leaving = request('switch_mode');

      // Act
      const dial = models.permissionPolicy.dialDecision(
        models.permissionPolicy.autonomyOf({ runMode: 'yolo', planFirst: true }),
        leaving,
      );

      // Assert
      expect(dial).toEqual({ kind: 'plan', level: 'ask' });
    });

    it('never answers always: with only an always option on offer, or none, it asks', () => {
      // Arrange
      const autopilot = models.permissionPolicy.autonomyOf({ runMode: 'yolo' });

      // Act
      const always = models.permissionPolicy.dialDecision(
        autopilot,
        request('edit', [OPTIONS[0]!, OPTIONS[2]!]),
      );
      const none = models.permissionPolicy.dialDecision(autopilot, request('edit', [OPTIONS[2]!]));

      // Assert
      expect([always, none]).toEqual([
        { kind: 'edit', level: 'ask' },
        { kind: 'edit', level: 'ask' },
      ]);
    });
  });

  describe('readOnlyDecision', () => {
    it.each<[ToolKind | undefined, PermissionOption[], PermissionDecision]>([
      ['read', OPTIONS, { outcome: 'selected', optionId: 'once' }],
      ['fetch', OPTIONS, { outcome: 'selected', optionId: 'once' }],
      ['search', [OPTIONS[0]!], { outcome: 'cancelled' }],
      ['edit', OPTIONS, { outcome: 'selected', optionId: 'no' }],
      [undefined, OPTIONS, { outcome: 'selected', optionId: 'no' }],
      [
        'execute',
        [{ id: 'never', name: 'Never', kind: 'reject_always' }],
        { outcome: 'cancelled' },
      ],
      ['execute', [OPTIONS[1]!], { outcome: 'cancelled' }],
      ['read', [OPTIONS[2]!], { outcome: 'cancelled' }],
    ])('decides a %s tool among %j as %j', (kind, options, expected) => {
      // Act
      const decision = models.permissionPolicy.readOnlyDecision(request(kind, options));

      // Assert
      expect(decision).toEqual(expected);
    });
  });

  describe('abilityRefusal', () => {
    const options: PermissionOption[] = [
      { id: 'yes', name: 'Allow', kind: 'allow_once' },
      { id: 'never', name: 'Never', kind: 'reject_once' },
    ];
    const refuse = (
      abilities: Parameters<PermissionPolicy['abilityRefusal']>[0],
      toolKind: ToolKind | undefined,
      offered = options,
    ) =>
      models.permissionPolicy.abilityRefusal(abilities, {
        ...(toolKind ? { toolKind } : {}),
        options: offered,
      });

    it('refuses writing to a type that may not write, and commands to one that may not run them', () => {
      // Act
      const decisions = [
        refuse({ mayWrite: false }, 'edit'),
        refuse({ mayWrite: false }, 'delete'),
        refuse({ mayWrite: false }, 'execute'),
        refuse({ mayRun: false }, 'execute'),
        refuse({ mayRun: false }, 'edit'),
        refuse({ mayWrite: false, mayRun: false }, undefined),
        refuse({}, 'execute'),
      ];

      // Assert
      expect(decisions).toEqual([
        { outcome: 'selected', optionId: 'never' },
        { outcome: 'selected', optionId: 'never' },
        undefined,
        { outcome: 'selected', optionId: 'never' },
        undefined,
        undefined,
        undefined,
      ]);
    });

    it('refuses once, and cancels when the request offers no once-refusal, even an always one', () => {
      // Act
      const once = refuse({ mayRun: false }, 'execute');
      const none = refuse({ mayRun: false }, 'execute', [
        options[0]!,
        { id: 'forever', name: 'Never', kind: 'reject_always' },
      ]);

      // Assert
      expect({ once, none }).toEqual({
        once: { outcome: 'selected', optionId: 'never' },
        none: { outcome: 'cancelled' },
      });
    });
  });
});
