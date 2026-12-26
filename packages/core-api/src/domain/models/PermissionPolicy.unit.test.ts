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
  describe('isCareful', () => {
    const policy = models.permissionPolicy;

    it.each<[string, { runMode: RunMode; levels?: typeof PRESET_LEVELS.careful }, boolean]>([
      ['manual', { runMode: 'manual' }, true],
      ['plan', { runMode: 'plan' }, true],
      ['streamlined', { runMode: 'streamlined' }, false],
      ['yolo', { runMode: 'yolo' }, false],
      [
        'a dial of the careful preset on a looser run mode',
        { runMode: 'yolo', levels: PRESET_LEVELS.careful },
        true,
      ],
      [
        'a custom dial that asks for reading too',
        { runMode: 'yolo', levels: { ...PRESET_LEVELS.careful, read: 'ask' } },
        true,
      ],
      [
        'a custom dial that lets people run commands',
        { runMode: 'manual', levels: { ...PRESET_LEVELS.careful, run: 'go' } },
        false,
      ],
      [
        'a custom dial that only tells about commits',
        { runMode: 'manual', levels: { ...PRESET_LEVELS.careful, commit: 'tell' } },
        false,
      ],
    ])('says whether a task on %s is pinned to careful mode', (_name, task, careful) => {
      // Act
      const result = policy.isCareful({ planFirst: false, ...task });

      // Assert
      expect(result).toBe(careful);
    });
  });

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

    it('falls back to allow always, and asks when no option allows the call', () => {
      // Arrange
      const autopilot = models.permissionPolicy.autonomyOf({ runMode: 'yolo' });

      // Act
      const always = models.permissionPolicy.dialDecision(
        autopilot,
        request('edit', [OPTIONS[0]!, OPTIONS[2]!]),
      );
      const none = models.permissionPolicy.dialDecision(autopilot, request('edit', [OPTIONS[2]!]));

      // Assert
      expect([always.decision, none]).toEqual([
        { outcome: 'selected', optionId: 'always' },
        { kind: 'edit', level: 'ask' },
      ]);
    });
  });

  describe('readOnlyDecision', () => {
    it.each<[ToolKind | undefined, PermissionOption[], PermissionDecision]>([
      ['read', OPTIONS, { outcome: 'selected', optionId: 'once' }],
      ['fetch', OPTIONS, { outcome: 'selected', optionId: 'once' }],
      ['search', [OPTIONS[0]!], { outcome: 'selected', optionId: 'always' }],
      ['edit', OPTIONS, { outcome: 'selected', optionId: 'no' }],
      [undefined, OPTIONS, { outcome: 'selected', optionId: 'no' }],
      [
        'execute',
        [{ id: 'never', name: 'Never', kind: 'reject_always' }],
        { outcome: 'selected', optionId: 'never' },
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
      { id: 'never', name: 'Never', kind: 'reject_always' },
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

    it('prefers refusing once, and cancels when the request offers no refusal', () => {
      // Act
      const once = refuse({ mayRun: false }, 'execute', [
        ...options,
        { id: 'no', name: 'No', kind: 'reject_once' },
      ]);
      const none = refuse({ mayRun: false }, 'execute', [options[0]!]);

      // Assert
      expect({ once, none }).toEqual({
        once: { outcome: 'selected', optionId: 'no' },
        none: { outcome: 'cancelled' },
      });
    });
  });
});
