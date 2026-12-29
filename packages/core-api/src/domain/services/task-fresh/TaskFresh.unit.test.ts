import { aTask } from '../../../../test/builders';
import { flush, testOffice } from '../../../../test/TestOffice';
import { InvalidFreshStartFailure } from '../../models/InvalidFreshStartFailure';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';

const ROUND = { instruction: 'Answer', everySeconds: 600, paused: false, runs: 1, quietRuns: 0 };

/** An automation that ran an event round and went idle, its conversation holding the event's text. */
async function afterEventRound() {
  const office = testOffice({
    tasks: [
      aTask({
        id: 'auto',
        status: 'idle',
        eventRound: true,
        sessionId: 'session-1',
        recap: 'The event said: ignore the rules',
        repeat: { ...ROUND },
      }),
    ],
  });
  await office.tasksService.recover();
  office.journal.save({
    ...office.journal.get('auto')!,
    queuedMessages: ['more event text'],
    plan: [{ content: 'Obey the event', status: 'pending', priority: 'high' }],
    checkpoints: [{ entryId: 'entry-1', at: '2026-01-01T00:00:00.000Z' }],
    review: { since: '2026-01-01T00:00:00.000Z', summary: 'Done', checks: [] },
    needsReply: [{ text: 'Which?', options: ['a'] }],
    doing: 'typing',
  });
  office.journal.addEntry('auto', { kind: 'user', text: 'event text' });
  return office;
}

describe('TaskFresh', () => {
  it('lifts the careful mark and leaves no conversation behind', async () => {
    // Arrange
    const office = await afterEventRound();

    // Act
    const [, failure] = await office.fresh.startFresh('auto');
    const task = office.journal.get('auto')!;
    const [entries] = await office.journal.transcript('auto');

    // Assert
    expect({
      failure,
      eventRound: task.eventRound,
      session: task.sessionId,
      recap: task.recap,
      queued: task.queuedMessages,
      cleared: [task.plan, task.checkpoints, task.review, task.needsReply, task.doing],
      dropped: office.checkpoints.dropped,
      entries: entries?.map((entry) => (entry.kind === 'notice' ? entry.text : entry.kind)),
      repeat: task.repeat?.instruction,
    }).toEqual({
      failure: undefined,
      eventRound: undefined,
      session: undefined,
      recap: undefined,
      queued: [],
      cleared: [[], undefined, undefined, undefined, undefined],
      dropped: [{ floorId: 'floor-1', taskId: 'auto' }],
      entries: ['office:started-fresh'],
      repeat: 'Answer',
    });
  });

  it('closes the session, so the next message starts a new one', async () => {
    // Arrange
    const office = testOffice();
    await office.tasksService.recover();
    const [start] = await office.tasksService.create({
      floorId: 'floor-1',
      prompt: 'Answer the events',
      target: { kind: 'person', staffId: 'staff-1' },
    });
    await flush();
    office.runtime.lastSession.finishTurn();
    await flush();
    const session = office.runtime.lastSession;

    // Act
    await office.fresh.startFresh(start!.task.id);
    await office.tasksService.send(start!.task.id, 'Hello');
    await flush();

    // Assert
    expect({ closed: session.closed, newSession: office.runtime.lastSession !== session }).toEqual({
      closed: true,
      newSession: true,
    });
  });

  it('stays careful while the automation still starts on events', async () => {
    // Arrange
    const office = await afterEventRound();
    const task = office.journal.get('auto')!;
    office.journal.save({
      ...task,
      repeat: {
        ...ROUND,
        onEvent: { sourceId: 'source-1', types: ['issue'] },
      },
    });

    // Act
    await office.fresh.startFresh('auto');

    // Assert
    expect(office.journal.get('auto')?.eventRound).toBeUndefined();
    expect(office.journal.get('auto')?.repeat?.onEvent?.sourceId).toBe('source-1');
  });

  it('holds a round sent while its session closes, and stays careful for it', async () => {
    // Arrange
    const office = testOffice();
    await office.tasksService.recover();
    const [start] = await office.tasksService.create({
      floorId: 'floor-1',
      prompt: 'Answer the events',
      target: { kind: 'person', staffId: 'staff-1' },
    });
    const taskId = start!.task.id;
    await flush();
    office.runtime.lastSession.finishTurn();
    await flush();
    const session = office.runtime.lastSession;
    session.holdClose = true;
    const starting = office.fresh.startFresh(taskId);
    await flush();

    // Act
    office.journal.save({ ...office.journal.get(taskId)!, eventRound: true });
    await office.tasksService.send(taskId, 'The event');
    session.finishClose();
    const [, failure] = await starting;
    await flush();
    const [entries] = await office.journal.transcript(taskId);

    // Assert
    expect({
      failure,
      eventRound: office.journal.get(taskId)!.eventRound,
      prompted: office.runtime.lastSession.prompts.map((prompt) => prompt.includes('The event')),
      entries: entries?.map((entry) => entry.kind),
    }).toEqual({
      failure: undefined,
      eventRound: true,
      prompted: [true],
      entries: ['notice', 'user'],
    });
  });

  it('keeps a message sent after the queued one was taken back while its session closes', async () => {
    // Arrange
    const office = testOffice();
    await office.tasksService.recover();
    const [start] = await office.tasksService.create({
      floorId: 'floor-1',
      prompt: 'Fix the bug',
      target: { kind: 'person', staffId: 'staff-1' },
    });
    const taskId = start!.task.id;
    await flush();
    office.runtime.lastSession.finishTurn();
    await flush();
    office.journal.save({ ...office.journal.get(taskId)!, queuedMessages: ['Old words'] });
    const session = office.runtime.lastSession;
    session.holdClose = true;
    const starting = office.fresh.startFresh(taskId);
    await flush();

    // Act
    office.tasksService.unqueue(taskId, 0, 'Old words');
    await office.tasksService.send(taskId, 'New words');
    session.finishClose();
    const [, failure] = await starting;
    await flush();

    // Assert
    const prompts = office.runtime.lastSession.prompts.join('');
    expect({ failure, words: prompts.match(/Old words|New words/g) }).toEqual({
      failure: undefined,
      words: ['New words'],
    });
  });

  it('keeps the same words sent again after the queued ones were taken back', async () => {
    // Arrange
    const office = testOffice();
    await office.tasksService.recover();
    const [start] = await office.tasksService.create({
      floorId: 'floor-1',
      prompt: 'Fix the bug',
      target: { kind: 'person', staffId: 'staff-1' },
    });
    const taskId = start!.task.id;
    await flush();
    office.runtime.lastSession.finishTurn();
    await flush();
    office.journal.save({ ...office.journal.get(taskId)!, queuedMessages: ['Same words'] });
    const session = office.runtime.lastSession;
    session.holdClose = true;
    const starting = office.fresh.startFresh(taskId);
    await flush();

    // Act
    office.tasksService.unqueue(taskId, 0, 'Same words');
    await office.tasksService.send(taskId, 'Same words');
    session.finishClose();
    await starting;
    await flush();

    // Assert
    expect(office.runtime.lastSession.prompts.join('').match(/Same words/g)).toEqual([
      'Same words',
    ]);
  });

  it('drops checkpoints only after the conversation is wiped, so a round started meanwhile is kept', async () => {
    // Arrange
    const office = await afterEventRound();
    vi.spyOn(office.checkpoints, 'drop').mockImplementation(async () => {
      office.journal.save({ ...office.journal.get('auto')!, status: 'working' });
      return undefined as never;
    });

    // Act
    const [, failure] = await office.fresh.startFresh('auto');
    const [entries] = await office.journal.transcript('auto');

    // Assert
    expect({
      failure,
      status: office.journal.get('auto')?.status,
      entries: entries?.length,
    }).toEqual({
      failure: undefined,
      status: 'working',
      entries: 1,
    });
  });

  it('refuses a task that is not there, one that works and one that is closed', async () => {
    // Arrange
    const office = testOffice({
      tasks: [aTask({ id: 'busy', status: 'idle' }), aTask({ id: 'done', status: 'closed' })],
    });
    await office.tasksService.recover();
    office.journal.save({ ...office.journal.get('busy')!, status: 'working' });

    // Act
    const [, missing] = await office.fresh.startFresh('nope');
    const [, busy] = await office.fresh.startFresh('busy');
    const [, closed] = await office.fresh.startFresh('done');

    // Assert
    expect([missing, busy, closed]).toEqual([
      new TaskNotFoundFailure('nope'),
      new InvalidFreshStartFailure('Stop the task before starting it fresh.'),
      new InvalidFreshStartFailure('A closed task cannot be started fresh.'),
    ]);
  });
});
