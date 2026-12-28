import { aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { StorageFailure } from '../../models/StorageFailure';
import { ActingLog, type ActingRecord, MAX_ACTS } from './ActingLog';

function anAct(overrides: Partial<ActingRecord> = {}): ActingRecord {
  return {
    id: 'a1',
    floorId: 'floor-1',
    taskId: 'task-1',
    taskTitle: 'Fix the bug',
    kind: 'commit',
    title: 'git commit',
    level: 'go',
    at: TEST_NOW,
    ...overrides,
  };
}

function setup(acts: ActingRecord[] = []) {
  const store = new InMemoryRepository<ActingRecord>(acts);
  const events = new RecordingEvents();
  const log = new ActingLog(store, events, new SequentialIds(), new FixedClock());
  return { store, events, log };
}

describe('ActingLog', () => {
  it('loads the acts newest first', async () => {
    // Arrange
    const { log } = setup([
      anAct({ id: 'old', at: '2026-01-01T00:00:00.000Z' }),
      anAct({ id: 'new' }),
    ]);

    // Act
    const [, failure] = await log.load();

    // Assert
    expect({ failure, ids: log.list().map((act) => act.id) }).toEqual({
      failure: undefined,
      ids: ['new', 'old'],
    });
  });

  it('passes on a storage failure while loading', async () => {
    // Arrange
    const { log, store } = setup();
    const failure = new StorageFailure(new Error('disk'));
    store.failOn('list', failure);

    // Act
    const [, loaded] = await log.load();

    // Assert
    expect(loaded).toBe(failure);
  });

  it('tells you what the dial says to tell, and logs what was done as you on its task', () => {
    // Arrange
    const { log, events, store } = setup();
    const task = aTask();

    // Act
    log.goneAhead({ task, kind: 'commit', level: 'tell', title: 'git commit', detail: '-m fix' });
    log.goneAhead({
      task: aTask({ staffId: undefined }),
      kind: 'outside',
      level: 'ask',
      title: 'Post a message',
    });

    // Assert
    expect({
      notices: events.ofType('notice').map((event) => event.notice),
      acts: log.list(),
      stored: store.all().length,
    }).toEqual({
      notices: [
        {
          kind: 'told',
          taskId: 'task-1',
          title: 'Fix the bug',
          action: 'git commit',
          actionKind: 'commit',
          staffId: 'staff-1',
        },
      ],
      acts: [
        {
          id: 'act-2',
          floorId: 'floor-1',
          taskId: 'task-1',
          taskTitle: 'Fix the bug',
          kind: 'outside',
          title: 'Post a message',
          level: 'ask',
          at: TEST_NOW,
        },
        {
          id: 'act-1',
          floorId: 'floor-1',
          taskId: 'task-1',
          taskTitle: 'Fix the bug',
          staffId: 'staff-1',
          kind: 'commit',
          title: 'git commit',
          detail: '-m fix',
          level: 'tell',
          at: TEST_NOW,
        },
      ],
      stored: 2,
    });
  });

  it('keeps how much of a title and a text was cut, on the act and on what it tells you', () => {
    // Arrange
    const { log, events } = setup();
    const action = { task: aTask(), kind: 'commit' as const, level: 'tell' as const };

    // Act
    log.goneAhead({ ...action, title: 'git push', titleCut: 3, detail: 'why', detailCut: 4 });

    // Assert
    expect({ act: log.list()[0], notice: events.ofType('notice')[0]?.notice }).toEqual({
      act: expect.objectContaining({ titleCut: 3, detailCut: 4 }),
      notice: expect.objectContaining({ actionCut: 3 }),
    });
  });

  it('keeps on the act that part of the request was not read', () => {
    // Arrange
    const { log } = setup();

    // Act
    log.goneAhead({
      task: aTask(),
      kind: 'commit',
      level: 'ask',
      title: 'git push',
      partlyUnread: true,
    });

    // Assert
    expect(log.list()[0]?.partlyUnread).toBe(true);
  });

  it('tells about other actions without logging them, and keeps quiet about an approved plan', () => {
    // Arrange
    const { log, events } = setup();
    const task = aTask({ staffId: undefined });

    // Act
    log.goneAhead({ task, kind: 'network', level: 'tell', title: 'npm install' });
    log.goneAhead({ task, kind: 'plan', level: 'tell', title: 'Leave plan mode' });
    log.goneAhead({ task, kind: 'edit', level: 'go', title: 'Edit a.ts' });

    // Assert
    expect({ notices: events.ofType('notice').length, acts: log.list() }).toEqual({
      notices: 1,
      acts: [],
    });
  });

  it('keeps at most the newest acts', async () => {
    // Arrange
    const acts = Array.from({ length: MAX_ACTS }, (_, i) =>
      anAct({ id: `a${i}`, at: new Date(Date.parse(TEST_NOW) - (i + 1) * 1000).toISOString() }),
    );
    const { log, store } = setup(acts);
    await log.load();

    // Act
    log.goneAhead({
      task: aTask(),
      kind: 'pullRequest',
      level: 'go',
      title: 'Open a pull request',
    });
    await Promise.resolve();

    // Assert
    expect({
      size: log.list().length,
      first: log.list()[0]?.id,
      dropped: store.find(`a${MAX_ACTS - 1}`),
    }).toEqual({ size: MAX_ACTS, first: 'act-1', dropped: undefined });
  });
});
