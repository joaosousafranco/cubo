import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';

import { aPerson, aSnapshot, aTask, NOW } from '../../../test/fixtures';
import { BOARD_COLUMNS, LivingFloor, WHITEBOARD_ROWS } from './LivingFloor';
import { OfficeSelectors } from './OfficeSelectors';

const selectors = new OfficeSelectors(new TaskStates());
const livingFloor = new LivingFloor(selectors);

const ADA = aPerson();
const RUI = aPerson({ id: 'staff-2', name: 'Rui' });
const EVA = aPerson({ id: 'staff-3', name: 'Eva', floorId: 'floor-2' });
const PEOPLE = [ADA, RUI, EVA];

const REPEAT = { instruction: 'Check', everySeconds: 600, paused: false, runs: 1 };

const snapshotWith = (tasks: TaskView[]) => aSnapshot({ staff: PEOPLE, tasks });

describe('LivingFloor', () => {
  describe('poseOf', () => {
    it.each([
      [[aTask({ status: 'working', doing: 'typing' })], 'typing'],
      [[aTask({ status: 'starting' })], 'thinking'],
      [[aTask({ status: 'waiting' })], 'waiting'],
      [[aTask({ status: 'idle', needsReply: [{ text: 'Q?', options: [] }] })], 'waiting'],
      [[aTask({ status: 'idle', parentTaskId: 'task-0' })], 'waiting'],
      [
        [
          aTask({ status: 'idle' }),
          aTask({ id: 'sub', staffId: 'staff-2', parentTaskId: 'task-1' }),
        ],
        'waiting',
      ],
      [[aTask({ status: 'idle' })], undefined],
      [[aTask({ status: 'idle', review: { since: NOW, summary: 'Done', checks: [] } })], undefined],
      [[aTask({ status: 'idle', repeat: REPEAT })], undefined],
      [[aTask({ status: 'failed' })], undefined],
      [[], undefined],
    ])('draws %#', (tasks, pose) => {
      // Act
      const drawn = livingFloor.poseOf(snapshotWith(tasks), ADA);

      // Assert
      expect(drawn).toBe(pose);
    });
  });

  it('shines a light over a desk whose person needs the user', () => {
    // Act
    const lights = [
      livingFloor.needsYou(snapshotWith([aTask({ status: 'waiting' })]), ADA),
      livingFloor.needsYou(
        snapshotWith([aTask({ status: 'idle', needsReply: [{ text: 'Q?', options: [] }] })]),
        ADA,
      ),
      livingFloor.needsYou(snapshotWith([aTask({ status: 'working' })]), ADA),
      livingFloor.needsYou(snapshotWith([]), ADA),
    ];

    // Assert
    expect(lights).toEqual([true, true, false, false]);
  });

  it('shines the light for a question on an idle task, though a queued task of theirs is newer', () => {
    // Arrange
    const snapshot = snapshotWith([
      aTask({ id: 'queued', status: 'queued', updatedAt: '2026-12-12T12:00:00.000Z' }),
      aTask({
        id: 'asks',
        status: 'idle',
        needsReply: [{ text: 'Q?', options: [] }],
        updatedAt: '2026-12-12T09:00:00.000Z',
      }),
    ]);

    // Act
    const shown = {
      light: livingFloor.needsYou(snapshot, ADA),
      state: selectors.personState(snapshot, ADA.id),
    };

    // Assert
    expect(shown).toEqual({ light: true, state: 'needsYou' });
  });

  it('draws a line for each hand-over between two people on the floor, once per pair', () => {
    // Arrange
    const snapshot = snapshotWith([
      aTask({ status: 'idle' }),
      aTask({ id: 'sub-1', staffId: 'staff-2', parentTaskId: 'task-1', title: 'Test it' }),
      aTask({ id: 'sub-2', staffId: 'staff-2', parentTaskId: 'task-1', title: 'Again' }),
      aTask({ id: 'sub-3', staffId: 'staff-1', parentTaskId: 'task-1', title: 'Myself' }),
      aTask({ id: 'sub-4', staffId: 'staff-3', parentTaskId: 'task-1', title: 'Elsewhere' }),
      aTask({ id: 'sub-5', staffId: 'staff-2', parentTaskId: 'gone', title: 'Lost' }),
      aTask({ id: 'sub-6', staffId: 'staff-2', parentTaskId: 'task-9', title: 'Away' }),
      aTask({ id: 'task-9', staffId: 'staff-3', floorId: 'floor-2', title: 'Far' }),
    ]);

    // Act
    const lines = livingFloor.handoffs(snapshot, 'floor-1');

    // Assert
    expect(lines.map(({ from, to, title }) => `${from.name}>${to.name}: ${title}`)).toEqual([
      'Ada>Rui: Test it',
    ]);
  });

  it('counts down to the soonest round of a repeating task that is not paused', () => {
    // Arrange
    const snapshot = snapshotWith([
      aTask({ repeat: { ...REPEAT, nextRunAt: '2026-12-12T10:30:00.000Z' } }),
      aTask({ id: 'task-2', repeat: { ...REPEAT, nextRunAt: '2026-12-12T10:10:00.000Z' } }),
      aTask({
        id: 'task-3',
        repeat: { ...REPEAT, paused: true, nextRunAt: '2026-12-12T10:05:00.000Z' },
      }),
      aTask({ id: 'task-4', repeat: REPEAT }),
    ]);
    const now = Date.parse('2026-12-12T10:00:00.000Z');

    // Act
    const round = livingFloor.nextRound(snapshot, 'floor-1');

    // Assert
    expect({
      task: round?.task.id,
      minutes: livingFloor.minutesUntil(round!.at, now),
      soon: livingFloor.minutesUntil('2026-12-12T10:00:10.000Z', now),
      due: livingFloor.minutesUntil('2026-12-12T09:59:00.000Z', now),
      none: livingFloor.nextRound(snapshotWith([]), 'floor-1'),
    }).toEqual({ task: 'task-2', minutes: 10, soon: 1, due: 0, none: undefined });
  });

  it('lists the work going on with its step, the busiest plans first, at most a few', () => {
    // Arrange
    const plan = [
      { content: 'Read', status: 'completed', priority: 'medium' },
      { content: 'Fix', status: 'in_progress', priority: 'medium' },
      { content: 'Test', status: 'pending', priority: 'medium' },
    ] as const;
    const snapshot = snapshotWith([
      aTask({ status: 'working', plan }),
      aTask({ id: 'task-2', status: 'waiting', title: 'Approve me' }),
      aTask({ id: 'task-3', status: 'idle', title: 'Done' }),
      ...Array.from({ length: WHITEBOARD_ROWS }, (_, index) =>
        aTask({ id: `more-${index}`, status: 'working', title: `More ${index}` }),
      ),
    ]);

    // Act
    const rows = livingFloor.whiteboard(snapshot, 'floor-1');

    // Assert
    expect({
      count: rows.length,
      first: {
        title: rows[0]?.task.title,
        step: rows[0]?.step,
        done: rows[0]?.done,
        total: rows[0]?.total,
      },
      second: rows[1]?.step,
    }).toEqual({
      count: WHITEBOARD_ROWS,
      first: { title: 'Fix the VAT rounding', step: 'Fix', done: 1, total: 3 },
      second: undefined,
    });
  });

  it('writes a playbook’s step on the whiteboard, even while the work waits for you between steps, never for failed work', () => {
    // Arrange
    const playbook = {
      playbookId: 'bug-fix',
      title: 'Bug fix',
      steps: [
        {
          title: 'Reproduce',
          who: { kind: 'agentType' as const, agentTypeId: 'software-engineer' },
          instructions: '',
        },
        { title: 'Approve', who: { kind: 'you' as const }, instructions: '' },
      ],
      step: 1,
      sentBack: 0,
      maxSendBacks: 1,
      state: 'yourStep' as const,
      done: [],
      touches: 0,
    };
    const snapshot = snapshotWith([
      aTask({ status: 'idle', playbook }),
      aTask({
        id: 'finished',
        status: 'idle',
        playbook: { ...playbook, state: 'done' },
        review: { since: NOW, summary: 'Done', checks: [] },
      }),
      aTask({ id: 'failed', status: 'failed', playbook: { ...playbook, state: 'running' } }),
    ]);

    // Act
    const rows = livingFloor
      .whiteboard(snapshot, 'floor-1')
      .map((row) => [row.task.id, row.step, row.done, row.total]);

    // Assert
    expect(rows).toEqual([['task-1', 'Approve', 1, 2]]);
  });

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
      const placed = livingFloor.boardColumnOf(aSnapshot({ tasks: [task] }), task);

      // Assert
      expect(placed).toBe(column);
    });

    it('shows a review packet over the next round, even on a repeating task', () => {
      // Act
      const placed = livingFloor.boardColumnOf(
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

  it('lays out the whiteboard columns left to right, every open task in each, sub-tasks too, the soonest round first', () => {
    // Arrange
    const plan = [{ content: 'Fix', status: 'in_progress', priority: 'medium' }] as const;
    const snapshot = snapshotWith([
      aTask({ id: 'q', status: 'queued', staffId: undefined, title: 'Queued' }),
      aTask({ id: 'w', status: 'working', plan, title: 'Working' }),
      aTask({ id: 'w2', status: 'working', title: 'Working two' }),
      aTask({
        id: 'later',
        status: 'idle',
        repeat: { ...REPEAT, nextRunAt: '2026-12-12T10:30:00.000Z' },
        title: 'Later',
      }),
      aTask({
        id: 'soon',
        status: 'idle',
        repeat: { ...REPEAT, nextRunAt: '2026-12-12T10:10:00.000Z' },
        title: 'Soon',
      }),
      aTask({
        id: 'sub',
        parentTaskId: 'w',
        staffId: 'staff-2',
        status: 'working',
        title: 'Sub-task',
      }),
      aTask({ id: 'idle', status: 'idle', title: 'Idle, finishing' }),
      aTask({
        id: 'asks',
        status: 'idle',
        needsReply: [{ text: 'Q?', options: [] }],
        title: 'Asks a question',
      }),
      aTask({ id: 'broke', status: 'failed', title: 'Failed' }),
      aTask({ id: 'elsewhere', floorId: 'floor-2', status: 'working', title: 'Away' }),
    ]);

    // Act
    const lanes = livingFloor.floorBoard(snapshot, 'floor-1');

    // Assert
    expect(lanes.map((lane) => [lane.column, lane.cards.map((card) => card.task.title)])).toEqual([
      ['queued', ['Queued']],
      ['working', ['Working', 'Working two', 'Sub-task', 'Idle, finishing']],
      ['needsYou', ['Asks a question']],
      ['failed', ['Failed']],
      ['readyForReview', []],
      ['next', ['Soon', 'Later']],
    ]);
  });

  it('counts Working, Needs you and Queued on the floor list as the whiteboard does, on one snapshot', () => {
    // Arrange
    const snapshot = snapshotWith([
      aTask({ id: 'lead', status: 'idle', title: 'Lead with a helper' }),
      aTask({ id: 'helper', parentTaskId: 'lead', staffId: 'staff-2', status: 'working' }),
      aTask({
        id: 'asking-helper',
        parentTaskId: 'lead',
        staffId: 'staff-2',
        status: 'waiting',
        pendingPermission: { id: 'p', title: 'Run tests', options: [], requestedAt: NOW },
      }),
      aTask({ id: 'question', status: 'idle', needsReply: [{ text: 'Q?', options: [] }] }),
      aTask({ id: 'rewound', status: 'idle', recap: 'Up to there' }),
      aTask({ id: 'working', status: 'working' }),
      aTask({ id: 'finishing', status: 'idle' }),
      aTask({
        id: 'between-rounds',
        status: 'idle',
        repeat: { ...REPEAT, nextRunAt: '2026-12-12T10:10:00.000Z' },
      }),
      aTask({ id: 'starting', status: 'starting' }),
      aTask({ id: 'queued', status: 'queued', staffId: undefined }),
      aTask({ id: 'broke', status: 'failed' }),
      aTask({ id: 'stopped', status: 'stopped' }),
    ]);

    // Act
    const activity = selectors.floorActivity(snapshot, 'floor-1');
    const lanes = livingFloor.floorBoard(snapshot, 'floor-1');
    const column = (name: string) => lanes.find((lane) => lane.column === name)?.cards.length;

    // Assert
    expect({
      list: { working: activity.working, needsYou: activity.needsYou, queued: activity.queued },
      whiteboard: {
        working: column('working'),
        needsYou: column('needsYou'),
        queued: column('queued'),
      },
    }).toEqual({
      list: { working: 4, needsYou: 3, queued: 2 },
      whiteboard: { working: 4, needsYou: 3, queued: 2 },
    });
  });

  it('puts the lead, step and next round on each whiteboard card', () => {
    // Arrange
    const plan = [
      { content: 'Read', status: 'completed', priority: 'medium' },
      { content: 'Fix', status: 'in_progress', priority: 'medium' },
    ] as const;
    const snapshot = snapshotWith([
      aTask({ id: 'w', status: 'working', plan, title: 'Working' }),
      aTask({
        id: 'r',
        status: 'idle',
        repeat: { ...REPEAT, nextRunAt: '2026-12-12T10:10:00.000Z' },
        title: 'Round',
      }),
      aTask({ id: 'q', status: 'queued', staffId: undefined, title: 'Queued' }),
    ]);

    // Act
    const byTitle = new Map(
      livingFloor
        .floorBoard(snapshot, 'floor-1')
        .flatMap((lane) => lane.cards.map((card) => [card.task.title, card])),
    );

    // Assert
    expect({
      work: {
        lead: byTitle.get('Working')?.people.map((p) => p.name),
        step: byTitle.get('Working')?.step,
        done: byTitle.get('Working')?.done,
        total: byTitle.get('Working')?.total,
        at: byTitle.get('Working')?.at,
      },
      round: { at: byTitle.get('Round')?.at },
      queued: { lead: byTitle.get('Queued')?.people },
    }).toEqual({
      work: { lead: ['Ada'], step: 'Fix', done: 1, total: 2, at: undefined },
      round: { at: '2026-12-12T10:10:00.000Z' },
      queued: { lead: [] },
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

  it('writes a countdown as minutes and seconds, hours past an hour, and never below zero', () => {
    // Act
    const labels = [
      livingFloor.countdownLabel(95_000),
      livingFloor.countdownLabel(7_500_000),
      livingFloor.countdownLabel(-5_000),
      livingFloor.countdownLabel(0),
    ];

    // Assert
    expect(labels).toEqual(['1:35', '2 h 05', '0:00', '0:00']);
  });

  it('gathers the people at work on one piece of work, from its sub-tasks down, at the table', () => {
    // Arrange
    const snapshot = snapshotWith([
      aTask({ status: 'working' }),
      aTask({ id: 'sub-1', staffId: 'staff-2', parentTaskId: 'task-1', status: 'working' }),
      aTask({ id: 'sub-2', staffId: 'staff-1', parentTaskId: 'sub-1', status: 'starting' }),
      aTask({ id: 'alone', staffId: 'staff-2', status: 'working', title: 'Alone' }),
      aTask({ id: 'queued', staffId: undefined, parentTaskId: 'alone', status: 'queued' }),
      aTask({ id: 'idle', staffId: 'staff-1', parentTaskId: 'alone', status: 'idle' }),
    ]);

    // Act
    const gathered = livingFloor.huddles(snapshot, 'floor-1');

    // Assert
    expect(
      gathered.map(({ task, people }) => [task.id, people.map((person) => person.name)]),
    ).toEqual([['task-1', ['Ada', 'Rui']]]);
  });
});
