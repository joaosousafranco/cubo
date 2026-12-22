import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import { anAgentType, aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { OfficeSelectors } from './OfficeSelectors';
import { type FlowLine, RECENT_CLOSED, TASK_GROUPS, TaskTree } from './TaskTree';

const taskTree = new TaskTree(new OfficeSelectors(new TaskStates()));

const ADA = aPerson();
const RUI = aPerson({ id: 'staff-2', name: 'Rui', agentTypeId: 'tester' });
const TESTER = anAgentType({ id: 'tester', title: 'Tester' });

const lead = (overrides: Partial<TaskView> = {}) =>
  aTask({ id: 'lead', title: 'Fix VAT', ...overrides });
const sub = (id: string, overrides: Partial<TaskView> = {}) =>
  aTask({
    id,
    title: `Part ${id}`,
    staffId: 'staff-2',
    agentTypeId: 'tester',
    parentTaskId: 'lead',
    createdAt: `2026-12-11T10:0${id.length}:00.000Z`,
    ...overrides,
  });

function snapshotOf(tasks: TaskView[]) {
  return aSnapshot({ staff: [ADA, RUI], agentTypes: [anAgentType(), TESTER], tasks });
}

describe('TaskTree', () => {
  describe('sub-tasks and who works on them', () => {
    it('lists a task’s sub-tasks oldest first', () => {
      // Arrange
      const snapshot = snapshotOf([lead(), sub('bb'), sub('a'), aTask({ id: 'other' })]);

      // Act
      const subs = taskTree.subTasksOf(snapshot, 'lead').map((task) => task.id);

      // Assert
      expect(subs).toEqual(['a', 'bb']);
    });

    it('names the worker, or their type while nobody has the task, or the type id when it is gone', () => {
      // Arrange
      const snapshot = snapshotOf([]);

      // Act
      const names = [
        taskTree.workerName(snapshot, aTask()),
        taskTree.workerName(snapshot, aTask({ staffId: undefined, agentTypeId: 'tester' })),
        taskTree.workerName(snapshot, aTask({ staffId: undefined, agentTypeId: 'poet' })),
      ];

      // Assert
      expect(names).toEqual(['Ada', 'Tester', 'poet']);
    });

    it('waits for the colleagues with an open sub-task, each once, only while the task itself is idle', () => {
      // Arrange
      const tasks = [
        lead({ status: 'idle' }),
        sub('a'),
        sub('b', { status: 'queued' }),
        sub('c', { status: 'closed' }),
      ];
      const working = snapshotOf([lead(), sub('a')]);

      // Act
      const idle = taskTree.colleaguesAwaited(snapshotOf(tasks), tasks[0]!);
      const busy = taskTree.colleaguesAwaited(working, lead());

      // Assert
      expect({ idle, busy }).toEqual({ idle: ['Rui'], busy: [] });
    });

    it.each<[string, TaskView[], string, ReturnType<TaskTree['stateDetailOf']>]>([
      [
        'a lead whose part is with one colleague is with them',
        [lead({ status: 'idle' }), sub('a')],
        'lead',
        { kind: 'with', name: 'Rui', more: 0 },
      ],
      [
        'a lead with several helpers is with the first and n more',
        [
          lead({ status: 'idle' }),
          sub('a'),
          sub('bb', { staffId: undefined }),
          sub('ccc', { staffId: 'staff-1', agentTypeId: 'engineer' }),
        ],
        'lead',
        { kind: 'with', name: 'Rui', more: 2 },
      ],
      [
        'a helper waiting for its lead is with its lead',
        [lead(), sub('a', { status: 'idle' })],
        'a',
        { kind: 'with', name: 'Ada', more: 0 },
      ],
      ['a starting task is starting', [lead({ status: 'starting' })], 'lead', { kind: 'starting' }],
      ['a turn that ended is finishing', [lead({ status: 'idle' })], 'lead', { kind: 'finishing' }],
      [
        'a followed pull request is merging',
        [lead({ status: 'idle', following: { since: '2026-12-11T10:00:00.000Z' } })],
        'lead',
        { kind: 'merging' },
      ],
      [
        "the director's quiet desk is monitoring",
        [lead({ status: 'idle', desk: true })],
        'lead',
        { kind: 'monitoring' },
      ],
      ['a task at work says nothing more', [lead()], 'lead', undefined],
    ])('details where a task stands: %s', (_, tasks, id, expected) => {
      // Arrange
      const snapshot = snapshotOf(tasks);
      const task = tasks.find((each) => each.id === id)!;

      // Act
      const detail = taskTree.stateDetailOf(snapshot, task);

      // Assert
      expect(detail).toEqual(expected);
    });

    it('lists a task’s open sub-tasks first and its closed ones last, each oldest first', () => {
      // Arrange
      const snapshot = snapshotOf([
        lead(),
        sub('ccc', { status: 'idle' }),
        sub('bb', { status: 'closed' }),
        sub('a'),
      ]);

      // Act
      const subs = taskTree.subTasksListed(snapshot, 'lead').map((task) => task.id);

      // Assert
      expect(subs).toEqual(['a', 'ccc', 'bb']);
    });

    it('lists no sub-tasks for a task that gave none out, and only its own when others have some', () => {
      // Arrange
      const snapshot = snapshotOf([
        lead(),
        aTask({ id: 'alone' }),
        sub('a', { parentTaskId: 'other' }),
      ]);

      // Act
      const subs = [
        taskTree.subTasksListed(snapshot, 'alone'),
        taskTree.subTasksListed(snapshot, 'lead'),
      ];

      // Assert
      expect(subs).toEqual([[], []]);
    });

    it('keeps sub-tasks oldest first when they are all closed or all open', () => {
      // Arrange
      const closed = snapshotOf([
        lead(),
        sub('bb', { status: 'closed' }),
        sub('a', { status: 'closed' }),
      ]);
      const open = snapshotOf([
        lead(),
        sub('bb', { status: 'waiting' }),
        sub('a', { status: 'stopped' }),
      ]);

      // Act
      const ids = [closed, open].map((snapshot) =>
        taskTree.subTasksListed(snapshot, 'lead').map((task) => task.id),
      );

      // Assert
      expect(ids).toEqual([
        ['a', 'bb'],
        ['a', 'bb'],
      ]);
    });

    it('splits the team of a task into its lead, whoever is still on a sub-task and whoever is done, oldest first', () => {
      // Arrange
      const snapshot = snapshotOf([
        lead(),
        sub('a', { status: 'closed' }),
        sub('bb'),
        sub('ccc', { status: 'closed' }),
        sub('dddd', { status: 'idle' }),
      ]);

      // Act
      const team = taskTree.taskTeam(snapshot, lead());

      // Assert
      expect({
        lead: team.lead.id,
        working: team.working.map((task) => task.id),
        done: team.done.map((task) => task.id),
      }).toEqual({ lead: 'lead', working: ['bb', 'dddd'], done: ['a', 'ccc'] });
    });

    it('keeps a closed lead as the lead, not among the done', () => {
      // Arrange
      const task = lead({ status: 'closed' });
      const snapshot = snapshotOf([task, sub('a', { status: 'closed' })]);

      // Act
      const team = taskTree.taskTeam(snapshot, task);

      // Assert
      expect({ lead: team.lead.id, done: team.done.map((worker) => worker.id) }).toEqual({
        lead: 'lead',
        done: ['a'],
      });
    });

    it.each(['queued', 'starting', 'working', 'idle', 'waiting', 'stopped', 'failed'] as const)(
      'counts a sub-task that is %s as still working',
      (status) => {
        // Arrange
        const snapshot = snapshotOf([lead(), sub('a', { status })]);

        // Act
        const team = taskTree.taskTeam(snapshot, lead());

        // Assert
        expect({ working: team.working.map((task) => task.id), done: team.done }).toEqual({
          working: ['a'],
          done: [],
        });
      },
    );
  });

  describe('taskGroup', () => {
    it.each([
      ['starting', 'queued'],
      ['waiting', 'needsYou'],
      ['failed', 'failed'],
      ['working', 'working'],
      ['idle', 'working'],
      ['queued', 'queued'],
      ['stopped', 'stopped'],
      ['closed', 'closed'],
    ] as const)('puts a %s task in %s', (status, group) => {
      // Act
      const found = taskTree.taskGroup(snapshotOf([]), aTask({ status }));

      // Assert
      expect(found).toBe(group);
    });

    it('has no Delivered group for open work: delivered work lists under Closed', () => {
      // Act
      const group = taskTree.taskGroup(
        snapshotOf([]),
        aTask({ status: 'closed', outcome: 'delivered' }),
      );

      // Assert
      expect({ groups: TASK_GROUPS, group }).toEqual({
        groups: ['needsYou', 'failed', 'readyForReview', 'working', 'queued', 'stopped', 'closed'],
        group: 'closed',
      });
    });

    it('puts a task whose turn asked the user something in needs you', () => {
      // Act
      const group = taskTree.taskGroup(
        snapshotOf([]),
        aTask({ status: 'idle', needsReply: [{ text: 'Docs?', options: [] }] }),
      );

      // Assert
      expect(group).toBe('needsYou');
    });

    it('counts an idle task whose colleagues still work as working', () => {
      // Arrange
      const snapshot = snapshotOf([lead({ status: 'idle' }), sub('a')]);

      // Act
      const group = taskTree.taskGroup(snapshot, lead({ status: 'idle' }));

      // Assert
      expect(group).toBe('working');
    });
  });

  describe('tasksPageList', () => {
    const tasks = [
      lead({ status: 'idle', updatedAt: '2026-12-11T09:00:00.000Z' }),
      sub('a'),
      aTask({
        id: 'q',
        title: 'Write docs',
        staffId: undefined,
        agentTypeId: 'poet',
        status: 'queued',
        updatedAt: '2026-12-11T11:00:00.000Z',
      }),
      aTask({ id: 'done', title: 'Old work', status: 'closed' }),
      aTask({ id: 'elsewhere', floorId: 'floor-2' }),
    ];
    const listOf = (filter: 'all' | 'open' | 'closed', query = '') =>
      taskTree
        .tasksPageList(snapshotOf(tasks), 'floor-1', filter, query)
        .map(({ group, tasks: listed }) => [group, listed.map((task) => task.id)]);

    it('groups the floor’s own tasks, with sub-tasks inside theirs', () => {
      // Act
      const all = listOf('all');

      // Assert
      expect(all).toEqual([
        ['working', ['lead']],
        ['queued', ['q']],
        ['closed', ['done']],
      ]);
    });

    it('filters open and closed tasks', () => {
      // Act
      const open = listOf('open');
      const closed = listOf('closed');

      // Assert
      expect({ open, closed }).toEqual({
        open: [
          ['working', ['lead']],
          ['queued', ['q']],
        ],
        closed: [['closed', ['done']]],
      });
    });

    it('searches by task, person or type, and finds a task by its sub-tasks', () => {
      // Act
      const byTitle = listOf('all', ' DOCS ');
      const byPerson = listOf('all', 'ada');
      const bySub = listOf('all', 'tester');
      const none = listOf('all', 'nothing');

      // Assert
      expect({ byTitle, byPerson, bySub, none }).toEqual({
        byTitle: [['queued', ['q']]],
        byPerson: [
          ['working', ['lead']],
          ['closed', ['done']],
        ],
        bySub: [['working', ['lead']]],
        none: [],
      });
    });

    it('counts every row each filter lists, the sub-tasks shown inside a task included', () => {
      // Act
      const counts = taskTree.taskFilterCounts(snapshotOf(tasks), 'floor-1', '');

      // Assert
      expect(counts).toEqual({ all: 4, open: 3, closed: 1 });
    });

    it('counts the rows a group lists: each task and the sub-tasks shown inside it, closed ones too', () => {
      // Arrange
      const closed = [
        lead({ status: 'closed' }),
        sub('a', { status: 'closed' }),
        sub('bb', { status: 'closed' }),
        aTask({ id: 'alone', status: 'closed' }),
      ];
      const snapshot = snapshotOf(closed);
      const [group] = taskTree.tasksPageList(snapshot, 'floor-1', 'closed', '');

      // Act
      const rows = taskTree.rowsListed(snapshot, group!.tasks);

      // Assert
      expect({ tasks: group!.tasks.length, rows }).toEqual({ tasks: 2, rows: 4 });
    });

    it('counts the sub-tasks per parent once per call, not once per task, group and filter', () => {
      // Arrange
      const snapshot = snapshotOf(tasks);
      const lookups = vi.spyOn(taskTree, 'subTasksListed');

      // Act
      const counts = taskTree.taskFilterCounts(snapshot, 'floor-1', '');
      const working = taskTree
        .tasksPageList(snapshot, 'floor-1', 'open', '')
        .find((list) => list.group === 'working');
      const rows = taskTree.rowsListed(snapshot, working!.tasks);
      const calls = lookups.mock.calls.length;
      lookups.mockRestore();

      // Assert
      expect({ counts, rows, lookups: calls }).toEqual({
        counts: { all: 4, open: 3, closed: 1 },
        rows: 2,
        lookups: 0,
      });
    });

    it('lists only the most recent closed tasks', () => {
      // Arrange
      const many = Array.from({ length: RECENT_CLOSED + 5 }, (_, i) =>
        aTask({
          id: `c${i}`,
          status: 'closed',
          updatedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
        }),
      );

      // Act
      const [closed] = taskTree.tasksPageList(snapshotOf(many), 'floor-1', 'closed', '');

      // Assert
      expect({ count: closed?.tasks.length, newest: closed?.tasks[0]?.id }).toEqual({
        count: RECENT_CLOSED,
        newest: `c${RECENT_CLOSED + 4}`,
      });
    });
  });

  describe('lineageOf', () => {
    it('goes from the task the user gave down to the part, and stops at a loop or a task that is gone', () => {
      // Arrange
      const deep = sub('b', { parentTaskId: 'a' });
      const looped = aTask({ id: 'x', parentTaskId: 'y' });
      const snapshot = snapshotOf([
        lead(),
        sub('a'),
        deep,
        looped,
        aTask({ id: 'y', parentTaskId: 'x' }),
      ]);

      // Act
      const chains = [deep, looped, aTask({ parentTaskId: 'gone' })].map((task) =>
        taskTree.lineageOf(snapshot, task).map((each) => each.id),
      );

      // Assert
      expect(chains).toEqual([['lead', 'a', 'b'], ['y', 'x'], ['task-1']]);
    });
  });

  describe('originOf', () => {
    it('tells a sub-task’s task and who gave it out', () => {
      // Arrange
      const snapshot = snapshotOf([lead(), sub('a')]);

      // Act
      const origin = taskTree.originOf(snapshot, sub('a'));

      // Assert
      expect(origin).toEqual({ kind: 'subTask', task: lead(), by: 'Ada' });
    });

    it('tells the task that started another, even when it or its person is gone', () => {
      // Arrange
      const snapshot = snapshotOf([lead({ staffId: 'gone' })]);

      // Act
      const started = taskTree.originOf(snapshot, aTask({ startedFrom: 'lead' }));
      const lost = taskTree.originOf(snapshot, aTask({ startedFrom: 'missing' }));
      const own = taskTree.originOf(snapshot, aTask());

      // Assert
      expect({ started, lost, own }).toEqual({
        started: { kind: 'startedFrom', task: lead({ staffId: 'gone' }) },
        lost: { kind: 'startedFrom' },
        own: undefined,
      });
    });
  });

  describe('originOf given by the floor director', () => {
    it('names the director who started the task for the user', () => {
      // Arrange
      const snapshot = snapshotOf([lead()]);

      // Act
      const origin = taskTree.originOf(
        snapshot,
        aTask({ givenByDirector: { staffId: 'staff-9', name: 'Marta' } }),
      );

      // Assert
      expect(origin).toEqual({ kind: 'givenByDirector', by: 'Marta' });
    });
  });

  describe('taskFlow', () => {
    const plan = (...statuses: ('pending' | 'in_progress' | 'completed')[]) =>
      statuses.map((status, i) => ({
        content: `Step ${i + 1}`,
        status,
        priority: 'medium' as const,
      }));

    it('draws the lead’s line and a line per sub-task, and counts the stations done', () => {
      // Arrange
      const task = lead({ status: 'idle', plan: plan('completed', 'in_progress', 'pending') });
      const snapshot = snapshotOf([
        task,
        sub('a', { status: 'working', plan: plan('in_progress') }),
      ]);

      // Act
      const flow = taskTree.taskFlow(snapshot, task, 'You');

      // Assert
      expect({
        lines: flow.lines.map((line) => [
          line.worker,
          line.now,
          line.stations.map((s) => `${s.kind}:${s.state}`),
        ]),
        progress: [flow.done, flow.total],
      }).toEqual({
        lines: [
          [
            'Ada',
            'Step 2',
            [
              'given:done',
              'plan:done',
              'plan:current',
              'plan:todo',
              'colleagues:current',
              'review:todo',
            ],
          ],
          ['Rui', 'Step 1', ['given:done', 'plan:current', 'report:todo']],
        ],
        progress: [3, 9],
      });
    });

    it('keeps the sub-tasks’ lines oldest first, closed ones in their place', () => {
      // Arrange
      const task = lead({ status: 'idle' });
      const snapshot = snapshotOf([task, sub('ccc'), sub('a', { status: 'closed' }), sub('bb')]);

      // Act
      const flow = taskTree.taskFlow(snapshot, task, 'You');

      // Assert
      expect(flow.root.children.map((line) => line.task.id)).toEqual(['a', 'bb', 'ccc']);
    });

    it('waits for the user’s review once the work is done, and names the colleagues', () => {
      // Arrange
      const task = lead({ status: 'idle', plan: plan('completed') });
      const snapshot = snapshotOf([
        task,
        sub('a', { status: 'closed', plan: plan('in_progress') }),
      ]);

      // Act
      const flow = taskTree.taskFlow(snapshot, task, 'You');

      // Assert
      expect({
        lead: flow.lines[0]!.stations.map((s) => [s.kind, s.state, s.label, s.count]),
        sub: flow.lines[1]!.stations.map((s) => s.state),
        now: flow.lines.map((line) => line.now),
      }).toEqual({
        lead: [
          ['given', 'done', 'You', undefined],
          ['plan', 'done', 'Step 1', undefined],
          ['colleagues', 'done', 'Rui', 1],
          ['review', 'yours', 'You', undefined],
        ],
        sub: ['done', 'done', 'done'],
        now: ['Step 1', 'Step 1'],
      });
    });

    it('branches a sub-task’s own sub-tasks from it, and never loops', () => {
      // Arrange
      const task = lead({ status: 'working' });
      const snapshot = snapshotOf([
        task,
        sub('a', { status: 'idle' }),
        sub('aa', { parentTaskId: 'a', status: 'closed', staffId: 'staff-1' }),
        sub('loop', { parentTaskId: 'aa', status: 'working' }),
        aTask({ id: 'lead-again', parentTaskId: 'loop', staffId: 'staff-1' }),
      ]);
      const looped = {
        ...snapshot,
        tasks: snapshot.tasks.map((t) => (t.id === 'lead' ? { ...t, parentTaskId: 'loop' } : t)),
      };

      // Act
      const flow = taskTree.taskFlow(looped, task, 'You');

      // Assert
      const shape = (line: FlowLine): unknown => [line.task.id, line.children.map(shape)];
      expect({
        tree: shape(flow.root),
        a: flow.root.children[0]!.stations.map((s) => `${s.kind}:${s.state}:${s.label}`),
        aa: flow.root.children[0]!.children[0]!.stations.map((s) => `${s.kind}:${s.label}`),
      }).toEqual({
        tree: ['lead', [['a', [['aa', [['loop', [['lead-again', []]]]]]]]]],
        a: ['given:done:Ada', 'colleagues:done:Ada', 'report:todo:Ada'],
        aa: ['given:Rui', 'colleagues:Rui', 'report:Rui'],
      });
    });

    it.each([
      ['closed', 'done'],
      ['stopped', 'stopped'],
      ['waiting', 'yours'],
      ['working', 'todo'],
    ] as const)('marks the review of a %s task %s', (status, state) => {
      // Act
      const flow = taskTree.taskFlow(snapshotOf([]), lead({ status }), 'You');

      // Assert
      expect(flow.lines[0]!.stations.at(-1)?.state).toBe(state);
    });

    it('marks the step under way of a stopped line as stopped, and its report too', () => {
      // Arrange
      const task = lead({ status: 'stopped', plan: plan('in_progress') });
      const snapshot = snapshotOf([task, sub('a', { status: 'failed' })]);

      // Act
      const flow = taskTree.taskFlow(snapshot, task, 'You');

      // Assert
      expect({
        lead: flow.lines[0]!.stations.map((s) => s.state),
        sub: flow.lines[1]!.stations.map((s) => s.state),
        now: flow.lines.map((line) => line.now),
      }).toEqual({
        lead: ['done', 'stopped', 'current', 'stopped'],
        sub: ['done', 'stopped'],
        now: [undefined, undefined],
      });
    });
  });
});
