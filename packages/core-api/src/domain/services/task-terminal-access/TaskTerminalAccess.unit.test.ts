import { aStaffMember, aTask } from '../../../../test/builders';
import { TestModels } from '../../../../test/TestModels';
import { flush, testOffice } from '../../../../test/TestOffice';
import { SequentialIds } from '../../../../test/TestSystem';
import type { TaskJournal } from '../task-journal/TaskJournal';
import { TaskTerminalAccess } from './TaskTerminalAccess';

/** The id of the card on show. */
const cardOf = (journal: TaskJournal, taskId = 'task-1'): string =>
  journal.get(taskId)?.pendingPermission?.id ?? 'no-card';

const models = new TestModels();

async function accessFor(tasks: ReturnType<typeof aTask>[]) {
  const office = testOffice({ tasks, staff: [aStaffMember({ name: 'Ada' })] });
  await office.tasksService.recover();
  const access = new TaskTerminalAccess(
    office.journal,
    office.floors,
    office.staff,
    office.permissions,
    new SequentialIds(),
    models.taskLifecycle,
  );
  return { office, access };
}

describe('TaskTerminalAccess', () => {
  it('seats a task at its floor, in its worktree, under its person’s name', async () => {
    // Arrange
    const worktree = {
      repository: '/work/orders-api',
      path: '/work/orders-api.worktrees/fix',
      branch: 'xp/fix',
    };
    const { access } = await accessFor([aTask({ status: 'idle', worktree })]);

    // Act
    const seat = await access.seat('task-1');

    // Assert
    expect(seat).toEqual({
      floorId: 'floor-1',
      name: 'Ada',
      cwd: '/work/orders-api.worktrees/fix',
    });
  });

  it('seats a task without a worktree or a person in the floor folder', async () => {
    // Arrange
    const { access } = await accessFor([aTask({ status: 'idle', staffId: undefined })]);

    // Act
    const seat = await access.seat('task-1');

    // Assert
    expect(seat).toEqual({ floorId: 'floor-1', name: 'An agent', cwd: '/work/orders-api' });
  });

  it('seats a sub-task in its parent’s folder', async () => {
    // Arrange
    const worktree = {
      repository: '/work/orders-api',
      path: '/work/orders-api.worktrees/fix',
      branch: 'xp/fix',
    };
    const { access } = await accessFor([
      aTask({ id: 'parent', status: 'idle', worktree }),
      aTask({ status: 'idle', parentTaskId: 'parent' }),
    ]);

    // Act
    const seat = await access.seat('task-1');

    // Assert
    expect(seat?.cwd).toBe('/work/orders-api.worktrees/fix');
  });

  it('seats nobody for a task it does not know, or on a floor that closed', async () => {
    // Arrange
    const { access } = await accessFor([aTask({ status: 'idle', floorId: 'gone' })]);

    // Act
    const seats = [await access.seat('nope'), await access.seat('task-1')];

    // Assert
    expect(seats).toEqual([undefined, undefined]);
  });

  it.each([
    ['allow', true],
    ['reject', false],
  ])('asks the user and hears %s', async (optionId, allowed) => {
    // Arrange
    const { office, access } = await accessFor([aTask({ status: 'idle', runMode: 'manual' })]);
    office.journal.save(aTask({ status: 'working', runMode: 'manual' }));
    const asking = access.approve('task-1', 'Run in terminal tab 1', 'npm test');
    await flush();
    const pending = office.journal.get('task-1')?.pendingPermission;

    // Act
    office.permissions.answer('task-1', cardOf(office.journal), optionId);

    // Assert
    expect([await asking, pending?.title, pending?.detail, pending?.toolKind]).toEqual([
      allowed,
      'Run in terminal tab 1',
      'npm test',
      'execute',
    ]);
  });

  it('gives the whole of what it asks for to the rule reviewer too, beside the request', async () => {
    // Arrange
    const { office, access } = await accessFor([aTask({ status: 'working', runMode: 'yolo' })]);
    const ask = vi.spyOn(office.permissions, 'ask');
    const command = `npm test ${'x'.repeat(5_000)}`;

    // Act
    await access.approve('task-1', 'Run in terminal tab 1', command);

    // Assert
    expect(ask.mock.calls[0]?.[2]).toEqual({
      title: 'Run in terminal tab 1',
      input: { command: 'Run in terminal tab 1', detail: command },
    });
  });

  it('lets a task whose run mode allows everything go ahead', async () => {
    // Arrange
    const { access } = await accessFor([aTask({ status: 'idle', runMode: 'yolo' })]);

    // Act
    const allowed = await access.approve('task-1', 'Close terminal tab 1', 'bash');

    // Assert
    expect(allowed).toBe(true);
  });

  it('says no when the question is cancelled', async () => {
    // Arrange
    const { access } = await accessFor([]);

    // Act
    const allowed = await access.approve('nope', 'Open a terminal tab', '/work');

    // Assert
    expect(allowed).toBe(false);
  });

  it('names the limit that refused what the user was not asked about', async () => {
    // Arrange
    const { access } = await accessFor([aTask({ status: 'working', runMode: 'manual' })]);

    // Act
    const decided = await access.decide('task-1', 'Run in terminal tab 1', 'git push -f');

    // Assert
    expect(decided).toEqual({ allowed: false, limit: 'Never force-push (short flag)' });
  });

  it('passes on why nobody was asked, for the tool to say', async () => {
    // Arrange
    const { office, access } = await accessFor([aTask({ status: 'working', runMode: 'manual' })]);
    vi.spyOn(office.permissions, 'ask').mockResolvedValue({
      outcome: 'cancelled',
      unasked: 'Too many already wait.',
    });

    // Act
    const decided = await access.decide('task-1', 'Run in terminal tab 1', 'npm test');

    // Assert
    expect(decided).toEqual({ allowed: false, unasked: 'Too many already wait.' });
  });

  it('gives the reviewer what a live tool would do, each part apart, as a one-off', async () => {
    // Arrange
    const { office, access } = await accessFor([aTask({ status: 'working', runMode: 'yolo' })]);
    const ask = vi.spyOn(office.permissions, 'ask');
    const action = { tool: 'web_press', input: { address: 'http://shop', key: 'Enter' } };

    // Act
    await access.decide('task-1', 'Press a key in browser tab 1', 'Enter', action);

    // Assert
    expect(ask.mock.calls[0]?.[2]).toEqual({
      title: 'Press a key in browser tab 1',
      ...action,
      onceOnly: true,
    });
  });

  it('puts where a link and a form really go on the card, apart from the text the page had a part in', async () => {
    // Arrange
    const { office, access } = await accessFor([aTask({ status: 'working', runMode: 'yolo' })]);
    const ask = vi.spyOn(office.permissions, 'ask');
    const action = {
      tool: 'web_click',
      input: { linkAddress: 'https://example.com/pay', formAddress: 'https://example.com/send' },
    };

    // Act
    await access.decide('task-1', 'Click in browser tab 1', '- button "Help" [ref=1]', action);
    await access.decide('task-1', 'Press a key in browser tab 1', 'Enter', {
      tool: 'web_press',
      input: { key: 'Enter' },
    });

    // Assert
    expect(ask.mock.calls.map(([, request]) => [request.linkAddress, request.formAddress])).toEqual(
      [
        ['https://example.com/pay', 'https://example.com/send'],
        [undefined, undefined],
      ],
    );
  });

  it('puts the page an action is on, and that part of it was not read, on the card and nowhere else', async () => {
    // Arrange
    const { office, access } = await accessFor([aTask({ status: 'working', runMode: 'yolo' })]);
    const ask = vi.spyOn(office.permissions, 'ask');
    const page = 'https://example.com/shop';

    // Act
    await access.decide('task-1', 'Click in browser tab 1', 'Pay', {
      tool: 'web_click',
      input: {},
      page,
      unread: true,
    });
    await access.decide('task-1', 'Type in terminal 1', 'ls', {
      tool: 'terminal_run',
      input: {},
      unread: true,
    });

    // Assert
    expect(
      ask.mock.calls.map(([, request, review]) => [
        request.pageAddress,
        request.pageUnread,
        request.partlyUnread,
        typeof review === 'object' && 'page' in review,
      ]),
    ).toEqual([
      [page, true, undefined, false],
      [undefined, undefined, undefined, false],
    ]);
  });

  it('passes on that part of what a live tool would do could not be read', async () => {
    // Arrange
    const { office, access } = await accessFor([aTask({ status: 'working', runMode: 'yolo' })]);
    const ask = vi.spyOn(office.permissions, 'ask');
    const action = { tool: 'web_press', input: { key: 'Enter' }, unread: true as const };

    // Act
    await access.decide('task-1', 'Press a key in browser tab 1', 'Enter', action);

    // Assert
    expect(ask.mock.calls[0]?.[2]).toEqual({
      title: 'Press a key in browser tab 1',
      ...action,
      onceOnly: true,
    });
  });

  it('gives the desk a way to read again what a live tool is about, as the same one-off', async () => {
    // Arrange
    const { office, access } = await accessFor([aTask({ status: 'working', runMode: 'yolo' })]);
    const ask = vi.spyOn(office.permissions, 'ask');
    const tool = 'terminal_send_keys';
    const later = { tool, input: { screen: 'Sure? [y/N]' } };
    const action = { tool, input: { screen: '$' }, again: () => later };

    // Act
    await access.decide('task-1', 'Type in terminal tab 1', 'y', action);

    // Assert
    const [, , given, lookAgain] = ask.mock.calls[0]!;
    expect([given, lookAgain?.()]).toEqual([
      { title: 'Type in terminal tab 1', tool, input: { screen: '$' }, onceOnly: true },
      { title: 'Type in terminal tab 1', ...later, onceOnly: true },
    ]);
  });
});
