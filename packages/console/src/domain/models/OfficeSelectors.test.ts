import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import {
  aCapability,
  aFloor,
  aHarness,
  anAgentType,
  aPerson,
  aSnapshot,
  aSpecChange,
  aTask,
  NOW,
} from '../../../test/fixtures';

import { BOARD_COLUMNS, OfficeSelectors } from './OfficeSelectors';

const REPEAT = { instruction: 'Check', everySeconds: 600, paused: false, runs: 1 };

describe('OfficeSelectors', () => {
  const selectors = new OfficeSelectors(new TaskStates());

  describe('boardColumnOf', () => {
    const REVIEW = { since: NOW, summary: 'Done', checks: [] } as const;
    const PLAYBOOK = {
      playbookId: 'bug-fix',
      title: 'Bug fix',
      steps: [
        {
          title: 'Fix',
          who: { kind: 'agentType' as const, agentTypeId: 'software-engineer' },
          instructions: '',
        },
      ],
      step: 0,
      sentBack: 0,
      maxSendBacks: 1,
      state: 'running' as const,
      done: [],
      touches: 0,
    };

    it.each([
      [aTask({ status: 'queued' }), 'queued'],
      [aTask({ status: 'working' }), 'working'],
      [aTask({ status: 'starting' }), 'queued'],
      [aTask({ status: 'waiting' }), 'needsYou'],
      [aTask({ status: 'idle', needsReply: [{ text: 'Q?', options: [] }] }), 'needsYou'],
      [aTask({ status: 'idle', review: REVIEW }), 'readyForReview'],
      [
        aTask({ status: 'idle', repeat: { ...REPEAT, nextRunAt: '2026-12-12T10:10:00.000Z' } }),
        'next',
      ],
      [
        aTask({
          status: 'idle',
          repeat: { ...REPEAT, paused: true, nextRunAt: '2026-12-12T10:10:00.000Z' },
        }),
        undefined,
      ],
      [aTask({ status: 'working', repeat: REPEAT }), 'working'],
      [aTask({ status: 'idle', playbook: { ...PLAYBOOK, state: 'yourStep' } }), 'needsYou'],
      [aTask({ status: 'idle', playbook: PLAYBOOK }), 'working'],
      [aTask({ status: 'idle', following: { since: NOW } }), 'working'],
      [aTask({ status: 'idle' }), 'working'],
      [aTask({ status: 'stopped' }), undefined],
      [aTask({ status: 'failed' }), 'failed'],
      [aTask({ status: 'failed', playbook: PLAYBOOK }), 'failed'],
    ])('places task %# in its column', (task, column) => {
      // Act
      const placed = selectors.boardColumnOf(aSnapshot({ tasks: [task] }), task);

      // Assert
      expect(placed).toBe(column);
    });

    it('shows a review packet over the next round, even on a repeating task', () => {
      // Act
      const placed = selectors.boardColumnOf(
        aSnapshot(),
        aTask({
          status: 'idle',
          review: REVIEW,
          repeat: { ...REPEAT, nextRunAt: '2026-12-12T10:10:00.000Z' },
        }),
      );

      // Assert
      expect(placed).toBe('readyForReview');
    });
  });

  it('lists the six board columns, left to right', () => {
    // Assert
    expect(BOARD_COLUMNS).toEqual([
      'queued',
      'working',
      'needsYou',
      'failed',
      'readyForReview',
      'next',
    ]);
  });

  it.each([
    ['the same items', true, (item: object) => [item], (item: object) => [item]],
    ['items in another order', false, (item: object) => [item, {}], (item: object) => [{}, item]],
    ['equal but other items', false, () => [{ a: 1 }], () => [{ a: 1 }]],
    ['lists of other lengths', false, (item: object) => [item], () => []],
  ])('compares %s', (_, expected, a, b) => {
    // Arrange
    const item = { a: 1 };

    // Act
    const same = selectors.sameItems(a(item), b(item));

    // Assert
    expect(same).toBe(expected);
  });

  it('needs a reply only while the task is idle, asks, and has no answer queued', () => {
    // Arrange
    const asks = { status: 'idle', needsReply: [{ text: 'Which?', options: [] }] } as const;

    // Act
    const needs = {
      asking: selectors.needsReply(aTask(asks)),
      answered: selectors.needsReply(aTask({ ...asks, queuedMessages: ['the answer'] })),
      working: selectors.needsReply(aTask({ ...asks, status: 'working' })),
      silent: selectors.needsReply(aTask({ status: 'idle' })),
    };

    // Assert
    expect(needs).toEqual({ asking: true, answered: false, working: false, silent: false });
  });

  it('finds things by id', () => {
    // Arrange
    const snapshot = aSnapshot({ tasks: [aTask()] });

    // Act
    const found = {
      floor: selectors.floorById(snapshot, 'floor-1'),
      person: selectors.personById(snapshot, 'staff-1'),
      task: selectors.taskById(snapshot, 'task-1'),
      agentType: selectors.agentTypeById(snapshot, 'software-engineer'),
      harness: selectors.harnessById(snapshot, 'claude-code'),
      missing: selectors.floorById(snapshot, undefined),
    };

    // Assert
    expect(found).toEqual({
      floor: aFloor(),
      person: aPerson(),
      task: aTask(),
      agentType: anAgentType(),
      harness: aHarness(),
      missing: undefined,
    });
  });

  it('leaves the departments nobody sits in out of the scene, but never the director office, and keeps them all for the board', () => {
    // Arrange
    const floor = aFloor({
      departments: [
        { id: 'dep-1', name: 'Engineering', color: 'violet' },
        { id: 'dep-2', name: 'Design', color: 'emerald' },
        { id: 'lead', name: "Director's office", color: 'amber', director: true },
      ],
    });
    const snapshot = aSnapshot({
      floors: [floor],
      staff: [aPerson({ id: 'a' }), aPerson({ id: 'b', floorId: 'other', departmentId: 'dep-2' })],
    });

    // Act
    const scene = selectors.sceneGroups(snapshot, floor);
    const board = selectors.departmentGroups(snapshot, floor);

    // Assert
    expect({
      scene: scene.map(({ department, staff }) => [department.id, staff.length]),
      board: board.map(({ department }) => department.id),
    }).toEqual({
      scene: [
        ['dep-1', 1],
        ['lead', 0],
      ],
      board: ['dep-1', 'dep-2', 'lead'],
    });
  });

  it('groups the staff of a floor by department', () => {
    // Arrange
    const floor = aFloor({
      departments: [
        { id: 'dep-1', name: 'Engineering', color: 'violet' },
        { id: 'dep-2', name: 'Design', color: 'emerald' },
      ],
    });
    const snapshot = aSnapshot({
      floors: [floor],
      staff: [
        aPerson({ id: 'a' }),
        aPerson({ id: 'b', departmentId: 'dep-2' }),
        aPerson({ id: 'c', floorId: 'other' }),
      ],
    });

    // Act
    const groups = selectors.departmentGroups(snapshot, floor);

    // Assert
    expect(groups).toEqual([
      { department: floor.departments[0], staff: [aPerson({ id: 'a' })] },
      { department: floor.departments[1], staff: [aPerson({ id: 'b', departmentId: 'dep-2' })] },
    ]);
    expect(selectors.staffOnFloor(snapshot, 'floor-1')).toEqual([
      aPerson({ id: 'a' }),
      aPerson({ id: 'b', departmentId: 'dep-2' }),
    ]);
  });

  it('lists open tasks newest first', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'old', updatedAt: '2026-12-11T09:00:00.000Z' }),
        aTask({ id: 'closed', status: 'closed' }),
        aTask({ id: 'new', updatedAt: '2026-12-11T11:00:00.000Z' }),
        aTask({ id: 'elsewhere', staffId: 'staff-2', floorId: 'floor-2' }),
      ],
    });

    // Act
    const tasks = {
      person: selectors.openTasksOf(snapshot, 'staff-1').map((t) => t.id),
      floor: selectors.openTasksOnFloor(snapshot, 'floor-1').map((t) => t.id),
    };

    // Assert
    expect(tasks).toEqual({ person: ['new', 'old'], floor: ['new', 'old'] });
  });

  it('lists the queue of a floor oldest first', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'second', status: 'queued', updatedAt: '2026-12-11T11:00:00.000Z' }),
        aTask({ id: 'first', status: 'queued', updatedAt: '2026-12-11T09:00:00.000Z' }),
        aTask({ id: 'running' }),
      ],
    });

    // Act
    const queue = selectors.queuedOnFloor(snapshot, 'floor-1').map((t) => t.id);

    // Assert
    expect(queue).toEqual(['first', 'second']);
  });

  it('says whom or what a queued task waits for: its person, or its type when it has none', () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [aPerson({ id: 'staff-1', name: 'Grace' })],
      agentTypes: [anAgentType({ id: 'software-engineer', title: 'Software Engineer' })],
    });

    // Act
    const queuedFor = {
      person: selectors.queuedForOf(snapshot, aTask({ staffId: 'staff-1' })),
      gonePerson: selectors.queuedForOf(snapshot, aTask({ staffId: 'gone' })),
      type: selectors.queuedForOf(
        snapshot,
        aTask({ staffId: undefined, agentTypeId: 'software-engineer' }),
      ),
      goneType: selectors.queuedForOf(snapshot, aTask({ staffId: undefined, agentTypeId: 'x' })),
    };

    // Assert
    expect(queuedFor).toEqual({
      person: { person: 'Grace' },
      gonePerson: { person: '…' },
      type: { type: 'Software Engineer' },
      goneType: { type: 'x' },
    });
  });

  it('lists the tasks made next first in a floor’s queue, the latest made next first', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'first', status: 'queued', updatedAt: '2026-12-11T09:00:00.000Z' }),
        aTask({ id: 'next-before', status: 'queued', prioritisedAt: '2026-12-11T10:00:00.000Z' }),
        aTask({ id: 'next', status: 'queued', prioritisedAt: '2026-12-11T10:30:00.000Z' }),
      ],
    });

    // Act
    const queue = selectors.queuedOnFloor(snapshot, 'floor-1').map((t) => t.id);

    // Assert
    expect(queue).toEqual(['next', 'next-before', 'first']);
  });

  it.each([
    [['idle', 'waiting', 'working'], 'needsYou'],
    [['idle', 'starting'], 'working'],
    [['starting', 'stopped'], 'queued'],
    [['working', 'queued'], 'working'],
    [['failed', 'queued'], 'failed'],
    [['queued', 'stopped'], 'queued'],
    [['stopped'], 'stopped'],
    [['closed'], 'noTask'],
    [[], 'noTask'],
  ] as const)('a person with tasks %j is %s', (statuses, expected) => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: statuses.map((status, index) => aTask({ id: `t${index}`, status })),
    });

    // Act
    const state = selectors.personState(snapshot, 'staff-1');

    // Assert
    expect(state).toBe(expected);
  });

  it('shows a helper whose part closed, on a main task still open, as delivered only when its outcome says so', () => {
    // Arrange
    const withPart = (part: Partial<TaskView>) =>
      aSnapshot({
        tasks: [
          aTask({ id: 'lead', staffId: 'staff-2', status: 'working' }),
          aTask({ id: 'part', status: 'closed', parentTaskId: 'lead', ...part }),
        ],
      });

    // Act
    const states = [
      selectors.personState(withPart({}), 'staff-1'),
      selectors.personState(withPart({ outcome: 'delivered' }), 'staff-1'),
      selectors.personState(withPart({ outcome: 'dropped' }), 'staff-1'),
    ];

    // Assert
    expect(states).toEqual(['closed', 'delivered', 'closed']);
  });

  it('names where a task stands as every view does, a cancelled one as stopped', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [aTask({ status: 'stopped', cancelledAt: '2026-12-11T12:00:00.000Z' })],
    });

    // Act
    const display = selectors.displayStateOf(snapshot, snapshot.tasks[0]!);

    // Assert
    expect(display).toEqual({ state: 'stopped' });
  });

  it('picks the task that needs the person most', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'latest', status: 'idle', updatedAt: '2026-12-11T12:00:00.000Z' }),
        aTask({ id: 'asking', status: 'waiting', updatedAt: '2026-12-11T09:00:00.000Z' }),
      ],
    });

    // Act
    const task = selectors.currentTaskOf(snapshot, 'staff-1');

    // Assert
    expect(task?.id).toBe('asking');
  });

  it("ranks a person's tasks by the state every view names, needs you first, then the latest", () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'queued', status: 'queued', updatedAt: '2026-12-11T12:00:00.000Z' }),
        aTask({ id: 'failed', status: 'failed', updatedAt: '2026-12-11T11:00:00.000Z' }),
        aTask({
          id: 'asks',
          status: 'idle',
          needsReply: [{ text: 'Which?', options: [] }],
          updatedAt: '2026-12-11T09:00:00.000Z',
        }),
      ],
    });
    const withoutQuestion = aSnapshot({ tasks: snapshot.tasks.slice(0, 2) });

    // Act
    const current = [
      selectors.currentTaskOf(snapshot, 'staff-1')?.id,
      selectors.currentTaskOf(withoutQuestion, 'staff-1')?.id,
    ];

    // Assert
    expect(current).toEqual(['asks', 'failed']);
  });

  it('has no current task for a free person', () => {
    // Act
    const task = selectors.currentTaskOf(aSnapshot(), 'staff-1');

    // Assert
    expect(task).toBeUndefined();
  });

  it('counts the activity on a floor by state: starting is queued, finishing is working, failed is never working', () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Grace' })],
      tasks: [
        aTask({ id: 'a', status: 'working' }),
        aTask({ id: 'b', status: 'starting' }),
        aTask({ id: 'c', status: 'waiting' }),
        aTask({ id: 'd', status: 'queued' }),
        aTask({ id: 'e', status: 'idle' }),
        aTask({ id: 'f', status: 'failed' }),
      ],
    });

    // Act
    const activity = selectors.floorActivity(snapshot, 'floor-1');

    // Assert
    expect(activity).toEqual({ working: 2, needsYou: 1, failed: 1, queued: 2 });
  });

  it("counts the director's desk as needing you only while it asks for a permission or a reply", () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({
          id: 'asks',
          desk: true,
          status: 'waiting',
          pendingPermission: {
            id: 'p1',
            title: 'Run tests?',
            options: [],
            requestedAt: '2026-12-12T10:00:00.000Z',
          },
        }),
        aTask({
          id: 'replied',
          desk: true,
          status: 'idle',
          needsReply: [{ text: 'Which floor?', options: [] }],
        }),
        aTask({ id: 'quiet', desk: true, status: 'idle' }),
      ],
    });

    // Act
    const activity = selectors.floorActivity(snapshot, 'floor-1');

    // Assert
    expect(activity.needsYou).toBe(2);
  });

  it('finds the latest part a helper did on a main task still open, but none the lead dismissed or whose main task closed', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'lead', staffId: 'staff-3', status: 'working' }),
        aTask({ id: 'done', staffId: 'staff-3', status: 'closed' }),
        aTask({
          id: 'reported',
          staffId: 'staff-7',
          status: 'closed',
          parentTaskId: 'lead',
          updatedAt: '2026-12-11T09:00:00.000Z',
        }),
        aTask({
          id: 'reported-again',
          staffId: 'staff-7',
          status: 'closed',
          parentTaskId: 'lead',
          updatedAt: '2026-12-11T10:00:00.000Z',
        }),
        aTask({
          id: 'dismissed',
          staffId: 'staff-8',
          status: 'closed',
          parentTaskId: 'lead',
          dismissedAt: '2026-12-11T10:00:00.000Z',
        }),
        aTask({ id: 'finished', staffId: 'staff-5', status: 'closed', parentTaskId: 'done' }),
      ],
    });
    const closed = aSnapshot({
      tasks: [aTask({ id: 'lead', status: 'closed' }), part('new', '2026-12-11T12:00:00.000Z')],
    });

    // Act
    const parts = ['staff-7', 'staff-8', 'staff-5'].map(
      (staffId) => selectors.helpingOn(snapshot, staffId)?.id,
    );

    // Assert
    expect(parts).toEqual(['reported-again', undefined, undefined]);
  });

  it('finds the main task of a sub-task, and stops at a loop', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'main' }),
        aTask({ id: 'sub', parentTaskId: 'main' }),
        aTask({ id: 'deep', parentTaskId: 'sub' }),
        aTask({ id: 'a', parentTaskId: 'b' }),
        aTask({ id: 'b', parentTaskId: 'a' }),
      ],
    });
    const task = (id: string) => selectors.taskById(snapshot, id)!;

    // Act
    const mains = [task('deep'), task('main'), task('a')].map(
      (each) => selectors.mainTaskOf(snapshot, each).id,
    );

    // Assert
    expect(mains).toEqual(['main', 'main', 'b']);
  });

  describe('playbooksFor', () => {
    it('gives a floor the playbooks for any floor and for its kind', () => {
      // Arrange
      const playbook = (id: string, floors: 'any' | 'git' | 'folder') => ({
        id,
        title: id,
        description: '',
        floors,
        sendBack: 1,
        steps: [],
        text: '',
        builtIn: false,
        record: { runs: 0, done: 0, untouched: 0 },
      });
      const snapshot = aSnapshot({
        floors: [aFloor(), aFloor({ id: 'repo', git: { baseBranch: 'main' } })],
        playbooks: [playbook('any', 'any'), playbook('git', 'git'), playbook('folder', 'folder')],
      });

      // Act
      const ids = [
        selectors.playbooksFor(snapshot, 'floor-1'),
        selectors.playbooksFor(snapshot, 'repo'),
      ].map((list) => list.map((one) => one.id));

      // Assert
      expect(ids).toEqual([
        ['any', 'folder'],
        ['any', 'git'],
      ]);
    });

    describe('a floor’s library', () => {
      const floors = [
        aFloor({ hiddenTypes: ['tester'], hiddenSkills: ['review'] }),
        aFloor({ id: 'floor-2' }),
      ];
      const library = aSnapshot({
        floors,
        agentTypes: [
          anAgentType({ id: 'builder' }),
          anAgentType({ id: 'tester' }),
          anAgentType({ id: 'mine', floorId: 'floor-1' }),
          anAgentType({ id: 'theirs', floorId: 'floor-2' }),
          anAgentType({ id: 'once', temporary: true }),
          anAgentType({ id: 'floor-director', hidden: true }),
          anAgentType({ id: 'synced', registry: 'src-1', floors: ['floor-2'] }),
        ],
        skills: [
          { id: 'plan', description: '', userInvocable: false, text: '', builtIn: true },
          { id: 'review', description: '', userInvocable: false, text: '', builtIn: true },
          {
            id: 'own',
            description: '',
            userInvocable: false,
            text: '',
            builtIn: false,
            floors: ['floor-1'],
          },
        ],
      });

      it('lists the office-wide skills a floor removed, and none with no floor or on a floor that removed none', () => {
        // Act
        const removed = [
          selectors.skillsRemovedFrom(library, 'floor-1').map((skill) => skill.id),
          selectors.skillsRemovedFrom(library, 'floor-2').map((skill) => skill.id),
          selectors.skillsRemovedFrom(library).map((skill) => skill.id),
        ];

        // Assert
        expect(removed).toEqual([['review'], [], []]);
      });

      it('lists the types and skills a floor’s library has, and the office-wide ones with no floor', () => {
        // Act
        const lists = {
          types: selectors.listedTypes(library, 'floor-1').map((type) => type.id),
          elsewhere: selectors.listedTypes(library, 'floor-2').map((type) => type.id),
          office: selectors.listedTypes(library).map((type) => type.id),
          skills: selectors.skillsOnFloor(library, 'floor-1').map((skill) => skill.id),
          officeSkills: selectors.skillsOnFloor(library).map((skill) => skill.id),
          otherSkills: selectors.skillsOnFloor(library, 'floor-2').map((skill) => skill.id),
        };

        // Assert
        expect(lists).toEqual({
          types: ['builder', 'mine'],
          elsewhere: ['builder', 'tester', 'theirs', 'synced'],
          office: ['builder', 'tester'],
          skills: ['plan', 'own'],
          officeSkills: ['plan', 'review'],
          otherSkills: ['plan', 'review'],
        });
      });
    });
  });

  describe('registryName', () => {
    it('names a registry by its name, else its address, else its id when it is gone', () => {
      // Arrange
      const snapshot = aSnapshot({
        skillSources: [
          { id: 'src-1', kind: 'git', url: 'https://git.example/team/skills', name: 'Team' },
          { id: 'src-2', kind: 'git', url: 'https://git.example/team/other' },
        ],
      });

      // Act
      const names = ['src-1', 'src-2', 'gone'].map((id) => selectors.registryName(snapshot, id));

      // Assert
      expect(names).toEqual(['Team', 'git.example/team/other', 'gone']);
    });
  });

  describe('spec changes', () => {
    describe('happy path', () => {
      it('finds a task’s intended change and a capability by id', () => {
        // Arrange
        const change = aSpecChange({ taskId: 'task-2' });
        const snapshot = aSnapshot({
          spec: [aCapability()],
          specChanges: [aSpecChange(), change],
        });

        // Act
        const found = {
          change: selectors.specChangeOf(snapshot, 'task-2'),
          capability: selectors.capabilityById(snapshot, 'capability-1')?.name,
        };

        // Assert
        expect(found).toEqual({ change, capability: 'Checkout' });
      });
    });

    describe('error handling', () => {
      it('finds nothing for a task without a change or a capability that is gone', () => {
        // Arrange
        const snapshot = aSnapshot({ specChanges: [aSpecChange()] });

        // Act
        const found = {
          change: selectors.specChangeOf(snapshot, 'task-9'),
          capability: selectors.capabilityById(snapshot, 'capability-1'),
        };

        // Assert
        expect(found).toEqual({ change: undefined, capability: undefined });
      });
    });
  });
});
