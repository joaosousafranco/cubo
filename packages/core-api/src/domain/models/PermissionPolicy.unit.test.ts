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

  describe('never less strict than a reading of the line as one', () => {
    // The patterns the dial read a command with before it read git word by word. They are the minimum.
    const COMMIT =
      /\bgit\s+(?:(?:-c|--(?:git-dir|work-tree|namespace|config-env|super-prefix|attr-source))\s+[^-\s]\S*\s+|-\S+\s+)*(?:commit|push|tag|merge|rebase|cherry-pick)\b/i;
    const minimum: readonly (readonly [ActionKind, RegExp])[] = [
      ['pullRequest', /\bpull[- ]request\b|\bmerge[- ]request\b|\b(?:pr|mr)\s+create\b/i],
      ['commit', COMMIT],
      [
        'network',
        /\b(?:npm|pnpm|yarn|bun)\s+(?:i|install|add|ci)\b|\bnpx\s|\bpip3?\s+install\b|\buv\s+(?:add|pip)\b|\bcargo\s+(?:add|install)\b|\bgo\s+(?:get|install)\b|\bgem\s+install\b|\b(?:apt|apt-get|brew|choco|winget)\s+install\b|\bdotnet\s+(?:add|restore)\b|\bcurl\b|\bwget\b|\binvoke-webrequest\b|\bgit\s+(?:clone|fetch|pull)\b/i,
      ],
      [
        'delete',
        /(?:^|[\s;&|`(])(?:rm|rmdir|del|rd)\s|\bremove-item\b|\bgit\s+(?:clean|reset\s+--hard)\b/i,
      ],
    ];
    const oldRow = (title: string): ActionKind =>
      minimum.find(([, pattern]) => pattern.test(title))?.[0] ?? 'run';
    const ALL_GO: Record<ActionKind, AutonomyLevel> = {
      read: 'go',
      edit: 'go',
      run: 'go',
      network: 'go',
      commit: 'go',
      pullRequest: 'go',
      outside: 'go',
      delete: 'go',
      schedule: 'go',
      shape: 'go',
    };
    const weighs = (title: string, row: ActionKind, parts?: readonly (readonly string[])[]) => {
      const onlyAsking = { ...ALL_GO, [row]: 'ask' as const };
      const asked = {
        ...request('execute'),
        title,
        ...(parts ? { commandParts: parts } : {}),
      };
      return (
        models.permissionPolicy.dialDecision({ levels: onlyAsking, planFirst: false }, asked)
          .level === 'ask'
      );
    };

    it.each<[string, ActionKind]>([
      ['git commit -m x', 'commit'],
      ['git push origin main', 'commit'],
      ['git tag v1', 'commit'],
      ['git merge topic', 'commit'],
      ['git rebase main', 'commit'],
      ['git cherry-pick abc', 'commit'],
      ['git clone u', 'network'],
      ['git fetch', 'network'],
      ['git pull', 'network'],
      ['git clean -fd', 'delete'],
      ['git reset --hard', 'delete'],
      ['git status', 'run'],
      ['GIT PUSH', 'commit'],
      ['git --no-pager push', 'commit'],
      ['git -c a=b commit -m x', 'commit'],
      ['git -C x push', 'commit'],
      ['git --git-dir x --work-tree y tag v1', 'commit'],
      ['git --namespace=n merge t', 'commit'],
      ['git -c merge status', 'commit'],
      ['git commit -m "drop the rm step"', 'commit'],
      ['bash -c "git push"', 'commit'],
      ["sh -c 'cd z; rm -r x'", 'delete'],
      ['echo "curl x"', 'network'],
      ['git -c user.name="A" commit', 'commit'],
      ['gh pr create --fill', 'pullRequest'],
      ['npm install && rm -r x', 'network'],
      ['rm -r x; git push', 'commit'],
      ['curl u | git fetch', 'network'],
      ['ls; rm a', 'delete'],
      ['git status\ngit push', 'commit'],
      ['git\npush', 'commit'],
      ['git reset\n--hard', 'delete'],
      ['cd x\nrm -r y', 'delete'],
      ['bash -c "cd z; rm -r x"; git -C "a b" push', 'delete'],
      ['bash -c "curl u"; git -C "a b" push', 'network'],
      ['bash -c "npm install"\ngit -C "a b" push', 'network'],
      ["sh -c 'git pull'; git -C 'a b' tag v1", 'network'],
      ["sh -c 'git clean'; git -C 'a b' commit", 'delete'],
    ])('weighs for %j at least the %s row', (title, row) => {
      // Arrange
      const before = oldRow(title);

      // Act
      const weighed = weighs(title, row);

      // Assert
      expect({ before, weighed }).toEqual({ before: row, weighed: true });
    });

    it.each<[string, readonly string[], ActionKind]>([
      ['Run command', ['git', 'push'], 'run'],
      ['git push', ['git push'], 'commit'],
      ['rm -r x', ['ls'], 'delete'],
      ['curl u', ['git', '-C', 'a b', 'push'], 'network'],
      ['bash -c "cd z; rm x"', ['git', '-C', 'a b', 'push'], 'delete'],
    ])('keeps for %j, given also in parts %j, at least the %s row', (title, words, row) => {
      // Arrange
      const before = oldRow(title);

      // Act
      const weighed = weighs(title, row, [words]);

      // Assert
      expect({ before, weighed }).toEqual({ before: row, weighed: true });
    });

    const VERBS = [
      'commit',
      'push',
      'tag',
      'merge',
      'rebase',
      'cherry-pick',
      'clone',
      'fetch',
      'pull',
      'clean',
      'reset --hard',
      'status',
    ];
    const OPTIONS_BEFORE = [
      '',
      '--no-pager ',
      '-C x ',
      '-c a=b ',
      '-c merge ',
      '-C "a b" ',
      "-C 'a b' ",
      '-C a\\ b ',
      '--git-dir x ',
      '--git-dir="a b" ',
      '--work-tree y ',
      '--namespace n ',
      '--config-env k=V ',
      '--super-prefix p ',
      '--attr-source s ',
      '-c -x ',
      '-C\nx\n',
    ];
    const BESIDE = [
      '',
      'ls',
      'curl u',
      'rm a',
      'bash -c "cd z; rm a"',
      'bash -c "curl u"',
      "sh -c 'git push'",
      'echo "gh pr create"',
    ];
    const JOINS = ['; ', ' && ', ' | ', '\n'];
    const gitCommands = VERBS.flatMap((verb) =>
      OPTIONS_BEFORE.map((options) => `git ${options}${verb}`),
    );
    const lines = gitCommands.flatMap((git) =>
      BESIDE.flatMap((other) =>
        other === ''
          ? [git, `"${git}"`, `bash -c '${git}'`]
          : JOINS.flatMap((join) => [`${other}${join}${git}`, `${git}${join}${other}`]),
      ),
    );

    it('keeps the minimum row of every verb, option, quoting and pair of commands', () => {
      // Arrange
      const read = lines.filter((line) => oldRow(line) !== 'run');

      // Act
      const lost = read.filter((line) => !weighs(line, oldRow(line)));

      // Assert
      expect({ lost, read: read.length > 1000 }).toEqual({ lost: [], read: true });
    });

    // A shell's words: what is quoted or escaped stays in one, without the quotes or the backslash.
    const wordsOf = (command: string) =>
      (command.match(/(?:"[^"]*"|'[^']*'|\\.|[^\s"'\\])+/g) ?? []).map((word) =>
        word.replace(/"([^"]*)"|'([^']*)'|\\(.)/g, '$1$2$3'),
      );
    const inParts = gitCommands.flatMap((git) =>
      BESIDE.flatMap((other) => {
        const own = { line: git, parts: [wordsOf(git)] };
        if (other === '') {
          return [own, { line: `bash -c '${git}'`, parts: [['bash', '-c', git]] }];
        }
        const beside = { line: other, parts: [wordsOf(other)] };
        return [
          [beside, own],
          [own, beside],
        ].map(([first, second]) => ({
          line: `${first!.line}; ${second!.line}`,
          parts: [...first!.parts, ...second!.parts],
        }));
      }),
    );

    it('keeps the minimum row of the joined line when the same commands come in parts', () => {
      // Arrange
      const read = inParts.filter(({ line }) => oldRow(line) !== 'run');

      // Act
      const lost = read.filter(({ line, parts }) => !weighs('Run command', oldRow(line), parts));

      // Assert
      expect({ lost, read: read.length > 1000 }).toEqual({ lost: [], read: true });
    });

    it('takes a command off the run row only when git has options before its verb', () => {
      // Arrange
      const optionsBeforeVerb = /\bgit\s+-/;
      const asOne = lines.map((line) => ({ line, title: line, parts: undefined }));
      const given = [...asOne, ...inParts.map((each) => ({ ...each, title: 'Run command' }))];
      const onRun = given.filter(({ line }) => oldRow(line) === 'run');

      // Act
      const left = onRun.filter(({ title, parts }) => {
        const asked = {
          ...request('execute'),
          title,
          ...(parts ? { commandParts: parts } : {}),
        };
        return models.permissionPolicy.actionKindOf(asked, false) !== 'run';
      });

      // Assert
      expect({
        withoutOptions: left.filter(({ line }) => !optionsBeforeVerb.test(line)),
        some: left.length > 0,
      }).toEqual({ withoutOptions: [], some: true });
    });

    it('finds word by word every commit the one pattern found', () => {
      // Arrange
      const commits = lines.filter((line) => COMMIT.test(line));

      // Act
      const missed = commits.filter((line) => !weighs(line, 'commit'));

      // Assert
      expect({ missed, commits: commits.length > 500 }).toEqual({ missed: [], commits: true });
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

    it('picks none of two one-time allows: you are asked which', () => {
      // Arrange
      const autopilot = models.permissionPolicy.autonomyOf({ runMode: 'yolo' });
      const two = [
        { id: 'file', name: 'Allow this file', kind: 'allow_once' as const },
        { id: 'folder', name: 'Allow the folder', kind: 'allow_once' as const },
      ];

      // Act
      const dial = models.permissionPolicy.dialDecision(autopilot, request('edit', two));

      // Assert
      expect(dial).toEqual({ kind: 'edit', level: 'ask' });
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

describe('PermissionPolicy, a request its call’s earlier reports filled in', () => {
  const policy = models.permissionPolicy;
  const once = [{ id: 'once', name: 'Allow', kind: 'allow_once' as const }];
  const open = { levels: PRESET_LEVELS.autopilot, planFirst: false };
  /** Every row goes but the one named, which asks. */
  const asksOn = (row: ActionKind) => ({
    levels: {
      ...open.levels,
      run: 'go' as const,
      shape: 'go' as const,
      schedule: 'go' as const,
      commit: 'go' as const,
      [row]: 'ask' as const,
    },
    planFirst: false,
  });

  it.each([
    ['a bare rules_add', { title: 'Save it', asAsked: { title: 'rules_add' } }, 'shape'],
    [
      'a bare schedule_repeat',
      { title: 'Run later', asAsked: { title: 'schedule_repeat' } },
      'schedule',
    ],
    [
      'a reported “git commit” title with other input',
      {
        title: 'git commit -m x',
        reportedKind: 'execute' as const,
        asAsked: { title: 'Permission requested' },
        commandParts: [['ls']],
      },
      'commit',
    ],
    [
      'a reported read of what asked for no kind',
      { title: 'Look', reportedKind: 'read' as const },
      'run',
    ],
  ] as const)('takes the stricter reading of %s', (_, filled, row) => {
    // Arrange
    const asked = { ...request(undefined, once), ...filled };

    // Act
    const dial = policy.dialDecision(asksOn(row), asked);

    // Assert
    expect(dial).toEqual({ kind: row, level: 'ask' });
  });

  it('names the row that acts as you where both readings go ahead', () => {
    // Arrange
    const asked = {
      ...request('execute', once),
      title: 'Publish',
      asAsked: { title: 'git push' },
    };

    // Act
    const dial = policy.dialDecision(open, asked);

    // Assert
    expect(dial.kind).toBe('commit');
  });

  it('takes the plan where one reading asks to leave plan mode and both ask', () => {
    // Arrange
    const asked = {
      ...request(undefined, once),
      reportedKind: 'switch_mode' as const,
      asAsked: { title: 'Permission requested' },
    };

    // Act
    const dial = policy.dialDecision({ levels: PRESET_LEVELS.careful, planFirst: true }, asked);

    // Assert
    expect(dial).toEqual({ kind: 'plan', level: 'ask' });
  });

  it('asks about a request part of which was not read, whatever the dial', () => {
    // Arrange
    const asked = { ...request('read', once), partlyUnread: true as const };

    // Act
    const dial = policy.dialDecision(open, asked);

    // Assert
    expect(dial).toEqual({ kind: 'read', level: 'ask' });
  });

  it('lets a standing rule cover a careful task only where both readings read', () => {
    // Arrange
    const asked = {
      ...request(undefined, once),
      reportedKind: 'read' as const,
      asAsked: { title: 'Permission requested' },
    };

    // Act
    const covers = policy.standingCovers('careful', asked);

    // Assert
    expect(covers).toBe(false);
  });
});
