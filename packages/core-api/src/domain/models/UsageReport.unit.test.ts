import type { UsageQuery } from '@cubo/contract/contract/Usage';
import { TestModels } from '../../../test/TestModels';
import type { UsageEntry, UsageSubject } from './UsageEntry';

const models = new TestModels();

const TODAY = '2026-12-11';

function anEntry(
  day: string,
  total: number,
  subject: Partial<UsageSubject> = {},
  overrides: Partial<UsageEntry> = {},
) {
  return {
    day,
    floorId: 'floor-1',
    subject: {
      kind: 'task',
      id: 'task-1',
      title: 'Fix it',
      agentTypeId: 'software-engineer',
      staffId: 'staff-1',
      ...subject,
    },
    turns: 1,
    input: 0,
    output: 0,
    cachedRead: 0,
    cachedWrite: 0,
    total,
    resent: 0,
    ...overrides,
  } satisfies UsageEntry;
}

describe('UsageReport', () => {
  it('starts a bucket on its day, its week’s Monday or its month’s first', () => {
    // Arrange
    const day = '2026-12-11';

    // Act
    const starts = [
      models.usageReport.bucketStart(day, 'day'),
      models.usageReport.bucketStart(day, 'week'),
      models.usageReport.bucketStart(day, 'month'),
    ];

    // Assert
    expect(starts).toEqual(['2026-12-11', '2026-12-07', '2026-12-01']);
  });

  it('adds up a week of one floor against the week before, with the cache and what was sent again', () => {
    // Arrange
    const entries = [
      anEntry(
        '2026-12-11',
        100,
        {},
        { input: 10, cachedRead: 60, cachedWrite: 30, output: 5, resent: 12 },
      ),
      anEntry('2026-12-05', 50, {
        kind: 'chat',
        id: 'chat-1',
        agentTypeId: undefined,
        staffId: undefined,
      }),
      anEntry('2026-12-04', 40),
      anEntry('2026-12-11', 999, {}, { floorId: 'floor-2' }),
    ];

    // Act
    const report = models.usageReport.usageReport(
      entries,
      [],
      { period: 'week', floorId: 'floor-1' },
      TODAY,
    );

    // Assert
    expect(report).toEqual(
      expect.objectContaining({
        period: 'week',
        by: 'day',
        from: '2026-12-05',
        to: TODAY,
        total: 150,
        previousTotal: 40,
        input: 10,
        output: 5,
        cachedRead: 60,
        cachedWrite: 30,
        cacheHitRate: 0.6,
        resent: 12,
        people: [{ staffId: 'staff-1', tokens: 100, cacheHitRate: 0.6 }],
        types: [{ agentTypeId: 'software-engineer', tokens: 100, cacheHitRate: 0.6 }],
        sources: [
          { kind: 'task', tokens: 100, cacheHitRate: 0.6 },
          { kind: 'chat', tokens: 50 },
        ],
      }),
    );
  });

  it('splits tokens into tasks, automations, apps and chats, counting the first three in the task list', () => {
    // Arrange
    const entries = [
      anEntry('2026-12-11', 100, { id: 'task-1', title: 'Fix it' }),
      anEntry('2026-12-11', 70, { kind: 'automation', id: 'auto-1', title: 'Nightly tidy' }),
      anEntry('2026-12-11', 40, { kind: 'app', id: 'app-1', title: 'Release notes' }),
      anEntry('2026-12-11', 30, {
        kind: 'chat',
        id: 'chat-1',
        agentTypeId: undefined,
        staffId: undefined,
      }),
    ];

    // Act
    const report = models.usageReport.usageReport(entries, [], { period: 'week' }, TODAY);

    // Assert
    expect({
      sources: report.sources,
      tasks: report.tasks.map((task) => task.taskId),
    }).toEqual({
      sources: [
        { kind: 'task', tokens: 100 },
        { kind: 'automation', tokens: 70 },
        { kind: 'app', tokens: 40 },
        { kind: 'chat', tokens: 30 },
      ],
      tasks: ['task-1', 'auto-1', 'app-1'],
    });
  });

  it('tells each task, day and person how much of their input the cache read', () => {
    // Arrange
    const entries = [
      anEntry('2026-12-10', 100, {}, { input: 20, cachedRead: 80 }),
      anEntry('2026-12-11', 100, {}, { input: 50, cachedRead: 30, cachedWrite: 20 }),
      anEntry('2026-12-11', 40, { id: 'task-2', staffId: 'staff-2' }, { output: 40 }),
    ];

    // Act
    const report = models.usageReport.usageReport(entries, [], { period: 'week' }, TODAY);

    // Assert
    expect({
      tasks: report.tasks.map((task) => [task.taskId, task.tokens, task.cacheHitRate]),
      days: report.history.slice(-2),
      people: report.people,
    }).toEqual({
      tasks: [
        ['task-1', 200, 0.55],
        ['task-2', 40, undefined],
      ],
      days: [
        { start: '2026-12-10', tokens: 100, cacheHitRate: 0.8 },
        { start: '2026-12-11', tokens: 140, cacheHitRate: 0.3 },
      ],
      people: [
        { staffId: 'staff-1', tokens: 200, cacheHitRate: 0.55 },
        { staffId: 'staff-2', tokens: 40 },
      ],
    });
  });

  it('shows the history by bucket against the office’s own average', () => {
    // Arrange
    const entries = [
      anEntry('2026-12-11', 70),
      anEntry('2026-12-01', 30),
      anEntry('2026-11-20', 40),
    ];

    // Act
    const byDay = models.usageReport.usageReport(entries, [], { period: 'week' }, TODAY);
    const byMonth = models.usageReport.usageReport(entries, [], { period: 'year' }, TODAY);
    const byWeek = models.usageReport.usageReport(entries, [], { period: 'quarter' }, TODAY);

    // Assert
    expect({
      days: byDay.history.map((bucket) => bucket.tokens),
      dayAverage: byDay.average,
      months: byMonth.history.slice(-3),
      monthAverage: byMonth.average,
      weeks: byWeek.history.length,
      lastWeek: byWeek.history.at(-1),
    }).toEqual({
      days: [0, 0, 0, 0, 0, 0, 70],
      dayAverage: Math.round(140 / 22),
      months: [
        { start: '2026-10-01', tokens: 0 },
        { start: '2026-11-01', tokens: 40 },
        { start: '2026-12-01', tokens: 100 },
      ],
      monthAverage: 70,
      weeks: 14,
      lastWeek: { start: '2026-12-07', tokens: 70 },
    });
  });

  it('runs a year’s months across the new year', () => {
    // Arrange
    const entries = [anEntry('2026-01-02', 10)];

    // Act
    const report = models.usageReport.usageReport(
      entries,
      [],
      { period: 'year', by: 'month' },
      '2027-01-10',
    );

    // Assert
    expect(report.history.slice(-2)).toEqual([
      { start: '2026-12-01', tokens: 0 },
      { start: '2027-01-01', tokens: 0 },
    ]);
  });

  it('counts tokens per delivered task, over all their days, on the floor asked for', () => {
    // Arrange
    const entries = [
      anEntry('2026-12-11', 100, { id: 'a' }),
      anEntry('2026-11-01', 50, { id: 'a' }),
      anEntry('2026-12-10', 30, { id: 'b' }),
    ];
    const tasks = [
      { id: 'a', floorId: 'floor-1', outcome: 'delivered', closedAt: '2026-12-11T09:00:00.000Z' },
      { id: 'b', floorId: 'floor-1', outcome: 'kept', closedAt: '2026-12-11T09:00:00.000Z' },
      { id: 'c', floorId: 'floor-1', outcome: 'delivered' },
      { id: 'd', floorId: 'floor-1', outcome: 'delivered', closedAt: '2026-11-01T09:00:00.000Z' },
      { id: 'e', floorId: 'floor-2', outcome: 'delivered', closedAt: '2026-12-11T09:00:00.000Z' },
      {
        id: 'untracked',
        floorId: 'floor-1',
        outcome: 'delivered',
        closedAt: '2026-12-10T09:00:00.000Z',
      },
    ];

    // Act
    const report = models.usageReport.usageReport(
      entries,
      tasks,
      { period: 'week', floorId: 'floor-1' },
      TODAY,
    );
    const none = models.usageReport.usageReport([], [], { period: 'week' }, TODAY);

    // Assert
    expect({
      delivered: report.delivered,
      none: none.delivered,
      rate: none.cacheHitRate,
      average: none.average,
    }).toEqual({
      delivered: { count: 2, tokens: 150, perTask: 150 },
      none: { count: 0, tokens: 0 },
      rate: undefined,
      average: 0,
    });
  });

  it('points out a task that takes far more than its type usually does', () => {
    // Arrange
    const entries = [
      anEntry('2026-12-11', 1000, { id: 'big', title: 'Big', staffId: undefined }),
      anEntry('2026-12-01', 100, { id: 'one' }),
      anEntry('2026-12-01', 120, { id: 'two' }),
      anEntry('2026-12-01', 90, { id: 'three' }),
      anEntry('2026-12-01', 110, { id: 'four' }),
      anEntry('2026-12-11', 40, { id: 'odd', agentTypeId: 'tester' }),
      anEntry('2026-12-11', 0, { id: 'untyped', agentTypeId: undefined }),
    ];

    // Act
    const report = models.usageReport.usageReport(entries, [], { period: 'week' }, TODAY);

    // Assert
    expect(report.tasks).toEqual([
      {
        taskId: 'big',
        title: 'Big',
        floorId: 'floor-1',
        agentTypeId: 'software-engineer',
        tokens: 1000,
        usual: 105,
        unusual: true,
      },
      {
        taskId: 'odd',
        title: 'Fix it',
        floorId: 'floor-1',
        agentTypeId: 'tester',
        staffId: 'staff-1',
        tokens: 40,
        unusual: false,
      },
      {
        taskId: 'untyped',
        title: 'Fix it',
        floorId: 'floor-1',
        agentTypeId: '',
        staffId: 'staff-1',
        tokens: 0,
        unusual: false,
      },
    ]);
  });

  it('never calls a task unusual against a type that usually takes nothing, and takes the middle of an odd count', () => {
    // Arrange
    const entries = [
      anEntry('2026-12-11', 50, { id: 'now' }),
      anEntry('2026-12-01', 0, { id: 'one' }),
      anEntry('2026-12-01', 0, { id: 'two' }),
      anEntry('2026-12-01', 0, { id: 'three' }),
    ];

    // Act
    const report = models.usageReport.usageReport(entries, [], { period: 'week' }, TODAY);

    // Assert
    expect(report.tasks[0]).toEqual(expect.objectContaining({ usual: 0, unusual: false }));
  });

  describe('by harness and model', () => {
    const opus = { harnessId: 'claude-code', modelId: 'opus', modelName: 'Opus' };
    const sonnet = { harnessId: 'claude-code', modelId: 'sonnet' };
    const gemini = { harnessId: 'gemini', modelId: 'opus' };
    const entries = [
      anEntry('2026-12-11', 100, { id: 'task-1' }, opus),
      anEntry('2026-12-10', 50, { id: 'task-1' }, sonnet),
      anEntry('2026-12-10', 30, { id: 'task-2' }, gemini),
      anEntry('2026-12-09', 20, { id: 'task-3' }, { harnessId: 'claude-code' }),
      anEntry('2026-12-08', 10, { id: 'task-4' }),
      anEntry('2026-12-03', 7, { id: 'task-1' }, opus),
    ];
    const delivered = ['task-1', 'task-2', 'task-3', 'task-4'].map((id) => ({
      id,
      floorId: 'floor-1',
      outcome: 'delivered',
      closedAt: '2026-12-10T12:00:00.000Z',
    }));
    const report = (query: Partial<UsageQuery> = {}) =>
      models.usageReport.usageReport(entries, delivered, { period: 'week', ...query }, TODAY);

    it('adds up per harness and per model to the total, with the buckets of rows that name none', () => {
      // Act
      const view = report();

      // Assert
      expect({
        total: view.total,
        harnesses: view.harnesses.map((each) => [each.harnessId, each.tokens]),
        models: view.models.map((each) => [
          each.harnessId,
          each.modelId,
          each.modelName,
          each.tokens,
        ]),
      }).toEqual({
        total: 210,
        harnesses: [
          ['claude-code', 170],
          ['gemini', 30],
          [undefined, 10],
        ],
        models: [
          ['claude-code', 'opus', 'Opus', 100],
          ['claude-code', 'sonnet', undefined, 50],
          ['gemini', 'opus', undefined, 30],
          ['claude-code', undefined, undefined, 20],
          [undefined, undefined, undefined, 10],
        ],
      });
    });

    it('narrows the totals, history, previous period and delivered tasks by harness', () => {
      // Act
      const view = report({ harnessId: 'gemini' });

      // Assert
      expect({
        total: view.total,
        previous: view.previousTotal,
        history: view.history.filter((each) => each.tokens > 0).map((each) => each.tokens),
        delivered: view.delivered.count,
        tasks: view.tasks.map((each) => each.taskId),
      }).toEqual({ total: 30, previous: 0, history: [30], delivered: 1, tasks: ['task-2'] });
    });

    it('narrows by model, and by its previous period', () => {
      // Act
      const view = report({ harnessId: 'claude-code', modelId: 'opus' });

      // Assert
      expect({
        total: view.total,
        previous: view.previousTotal,
        delivered: view.delivered.count,
      }).toEqual({
        total: 100,
        previous: 7,
        delivered: 1,
      });
    });

    it('offers every harness and model of the period whatever is filtered', () => {
      // Act
      const view = report({ harnessId: 'gemini', modelId: 'opus' });

      // Assert
      expect(view.filters).toEqual({
        harnesses: ['claude-code', 'gemini'],
        models: [
          { harnessId: 'claude-code', modelId: 'opus', modelName: 'Opus' },
          { harnessId: 'claude-code', modelId: 'sonnet' },
          { harnessId: 'gemini', modelId: 'opus' },
        ],
      });
    });

    it('keeps the name a model got from an earlier row in the options', () => {
      // Arrange
      const named = [
        anEntry('2026-12-11', 1, { id: 'a' }, opus),
        anEntry('2026-12-10', 1, { id: 'b' }, { harnessId: 'claude-code', modelId: 'opus' }),
      ];

      // Act
      const view = models.usageReport.usageReport(named, [], { period: 'week' }, TODAY);

      // Assert
      expect(view.filters.models).toEqual([opus]);
    });
  });
});
