import {
  aCapability,
  aFloor,
  aHarness,
  anAgentType,
  aPerson,
  aSnapshot,
  aSpecChange,
  aTask,
} from '../../../test/fixtures';
import { OfficeSelectors } from './OfficeSelectors';

describe('OfficeSelectors', () => {
  const selectors = new OfficeSelectors();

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
    [['idle', 'waiting', 'working'], 'waiting'],
    [['idle', 'starting'], 'working'],
    [['failed', 'queued'], 'failed'],
    [['queued', 'stopped'], 'queued'],
    [['stopped'], 'idle'],
    [['closed'], 'free'],
    [[], 'free'],
  ] as const)('a person with tasks %j is %s', (statuses, expected) => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: statuses.map((status, index) => aTask({ id: `t${index}`, status })),
    });

    // Act
    const status = selectors.personStatus(snapshot, 'staff-1');

    // Assert
    expect(status).toBe(expected);
  });

  it.each([
    [{ status: 'stopped', cancelledAt: '2026-12-11T12:00:00.000Z' }, 'cancelled'],
    [{ status: 'stopped' }, 'stopped'],
    [{ status: 'idle' }, 'idle'],
  ] as const)('a task %j shows %s on its chip', (fields, expected) => {
    // Arrange
    const task = aTask(fields);

    // Act
    const chip = selectors.taskChip(task);

    // Assert
    expect(chip).toBe(expected);
  });

  it.each([
    [[{ status: 'stopped', cancelledAt: '2026-12-11T12:00:00.000Z' }], 'cancelled'],
    [[{ status: 'stopped' }], 'idle'],
    [
      [
        { status: 'idle', updatedAt: '2026-12-11T12:00:00.000Z' },
        {
          status: 'stopped',
          cancelledAt: '2026-12-11T09:00:00.000Z',
          updatedAt: '2026-12-11T09:00:00.000Z',
        },
      ],
      'idle',
    ],
    [
      [{ status: 'working' }, { status: 'stopped', cancelledAt: '2026-12-11T09:00:00.000Z' }],
      'working',
    ],
    [[], 'free'],
  ] as const)('a person with tasks %j shows %s on their chip', (tasks, expected) => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: tasks.map((fields, index) => aTask({ id: `t${index}`, ...fields })),
    });

    // Act
    const chip = selectors.personChip(snapshot, 'staff-1');

    // Assert
    expect(chip).toBe(expected);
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

  it('has no current task for a free person', () => {
    // Act
    const task = selectors.currentTaskOf(aSnapshot(), 'staff-1');

    // Assert
    expect(task).toBeUndefined();
  });

  it('counts the activity on a floor', () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Grace' })],
      tasks: [
        aTask({ id: 'a', status: 'working' }),
        aTask({ id: 'b', status: 'starting' }),
        aTask({ id: 'c', status: 'waiting' }),
        aTask({ id: 'd', status: 'queued' }),
        aTask({ id: 'e', status: 'idle' }),
      ],
    });

    // Act
    const activity = selectors.floorActivity(snapshot, 'floor-1');

    // Assert
    expect(activity).toEqual({ working: 2, waiting: 1, queued: 1 });
  });

  it('finds the latest part a helper did on a main task still open, unless they were dismissed or it closed', () => {
    // Arrange
    const part = (
      id: string,
      updatedAt: string,
      extra: Partial<Parameters<typeof aTask>[0]> = {},
    ) =>
      aTask({
        id,
        staffId: 'staff-2',
        status: 'closed',
        parentTaskId: 'lead',
        updatedAt,
        ...extra,
      });
    const open = aSnapshot({
      tasks: [
        aTask({ id: 'lead', staffId: 'staff-1', status: 'working' }),
        part('old', '2026-12-11T10:00:00.000Z'),
        part('new', '2026-12-11T12:00:00.000Z'),
        part('dismissed', '2026-12-11T13:00:00.000Z', { dismissedAt: '2026-12-11T13:00:00.000Z' }),
      ],
    });
    const closed = aSnapshot({
      tasks: [aTask({ id: 'lead', status: 'closed' }), part('new', '2026-12-11T12:00:00.000Z')],
    });

    // Act
    const found = [
      selectors.helpingOn(open, 'staff-2')?.id,
      selectors.helpingOn(closed, 'staff-2'),
    ];

    // Assert
    expect(found).toEqual(['new', undefined]);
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
