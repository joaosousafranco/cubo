import type { RuleView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { DEFAULT_COMPACTION } from '@cubo/contract/kernel/Compaction';
import { screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { aPerson, aRule, aSnapshot, aTask, NOW } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { FINISH_MESSAGE } from '../../../domain/models/TaskRoom';
import { ContextMeter, FinishButton, HowItEnds, OnItNow, taskMeter } from './TaskRoomParts';

const ADA = aPerson();
const REVIEW = { since: NOW, summary: 'Done.', checks: [] };

function renderPart(ui: ReactNode, tasks: readonly TaskView[] = [], rules: RuleView[] = []) {
  return renderWithOffice(ui, {
    snapshot: aSnapshot({ staff: [ADA, aPerson({ id: 'staff-2', name: 'Rui' })], tasks, rules }),
  });
}

describe('OnItNow', () => {
  it('shows the lead and each colleague on an open sub-task, and opens one', async () => {
    // Arrange
    const lead = aTask({ id: 'lead' });
    const tasks = [
      lead,
      aTask({ id: 'sub-1', parentTaskId: 'lead', staffId: 'staff-2', title: 'Test it' }),
      aTask({ id: 'sub-2', parentTaskId: 'lead', staffId: 'gone', title: 'Review it' }),
      aTask({ id: 'sub-3', parentTaskId: 'lead', status: 'closed', title: 'Old' }),
    ];
    const { user } = renderPart(<OnItNow task={lead} person={ADA} />, tasks);

    // Act
    await user.click(screen.getByRole('button', { name: 'Open “Test it” (Rui)' }));

    // Assert
    expect({
      lead: screen.getByText('Ada leads'),
      someone: screen.getByRole('button', { name: 'Open “Review it” (someone)' }),
      closed: screen.queryByText(/Old/),
      url: locationSpy.current,
    }).toEqual({
      lead: expect.anything(),
      someone: expect.anything(),
      closed: null,
      url: '/?person=staff-2&task=sub-1',
    });
  });

  it('shows nothing when nobody else is on the task', () => {
    // Arrange
    const lead = aTask({ id: 'lead' });

    // Act
    renderPart(<OnItNow task={lead} person={ADA} />, [lead]);

    // Assert
    expect(screen.queryByRole('region', { name: 'On it now' })).toBeNull();
  });
});

describe('ContextMeter', () => {
  const closed = (id: string, tokens: number) => aTask({ id, status: 'closed', tokens });
  const USUAL = [
    closed('a', 100_000),
    closed('b', 300_000),
    closed('c', 500_000),
    closed('d', 700_000),
  ];

  it('shows how full the context is, and the tokens far above what the type usually takes', () => {
    // Arrange
    const task = aTask({ id: 'now', usage: { used: 900, size: 1000 }, tokens: 1_500_000 });

    // Act
    renderPart(<ContextMeter {...taskMeter(task)} />, [task, ...USUAL]);

    // Assert
    const meter = screen.getByRole('progressbar', { name: 'Context in use' });
    expect({
      value: meter.getAttribute('aria-valuenow'),
      bar: meter.firstElementChild?.className,
      tokens: screen.getByText('1.5M tokens').className,
      usual: screen.getByText('usually 300K–700K'),
    }).toEqual({
      value: '90',
      bar: expect.stringContaining('bg-destructive'),
      tokens: 'text-warning',
      usual: expect.anything(),
    });
  });

  it('shows how much of the input came from the prompt cache, marking a low share once there is enough input', () => {
    // Arrange
    const tasks = [
      aTask({ id: 'warm', tokens: 10, cache: { read: 90_000, input: 100_000 } }),
      aTask({ id: 'cold', tokens: 10, cache: { read: 10_000, input: 100_000 } }),
      aTask({ id: 'small', tokens: 10, cache: { read: 0, input: 1000 } }),
      aTask({ id: 'none', tokens: 10, cache: { read: 0, input: 0 } }),
    ];

    // Act
    renderPart(
      <div>
        {tasks.map((task) => (
          <ContextMeter key={task.id} {...taskMeter(task)} />
        ))}
      </div>,
      tasks,
    );

    // Assert
    expect(
      screen
        .getAllByText(/from cache/)
        .map((rate) => [rate.textContent, rate.className.includes('text-warning')]),
    ).toEqual([
      ['90% from cache', false],
      ['10% from cache', true],
      ['0% from cache', false],
    ]);
    expect(screen.getByText('90% from cache').title).toBe(
      '90% of its 100K input tokens were read from the prompt cache, which costs less.',
    );
  });

  it('colours a fuller context as a warning, and leaves out the usual when there is none', () => {
    // Arrange
    const task = aTask({ usage: { used: 650, size: 1000 } });

    // Act
    renderPart(<ContextMeter {...taskMeter(task)} />, [task]);

    // Assert
    expect({
      bar: screen.getByRole('progressbar').firstElementChild?.className,
      usual: screen.queryByText(/usually/),
      tokens: screen.getAllByText(/tokens/).length,
    }).toEqual({ bar: expect.stringContaining('bg-warning'), usual: null, tokens: 1 });
  });

  it('reads an unknown context size as empty, and tokens within the usual plainly', () => {
    // Arrange
    const task = aTask({ id: 'now', usage: { used: 100, size: 0 }, tokens: 400_000 });

    // Act
    renderPart(<ContextMeter {...taskMeter(task)} />, [task, ...USUAL]);

    // Assert
    expect({
      value: screen.getByRole('progressbar').getAttribute('aria-valuenow'),
      bar: screen.getByRole('progressbar').firstElementChild?.className,
      tokens: screen.getByText('400K tokens').className,
    }).toEqual({ value: '0', bar: expect.stringContaining('bg-primary'), tokens: '' });
  });

  it('shows the tokens of a harness that reports no context', () => {
    // Arrange
    const task = aTask({ tokens: 2000 });

    // Act
    renderPart(<ContextMeter {...taskMeter(task)} />, [task]);

    // Assert
    expect({
      tokens: screen.getByText('2K tokens'),
      meter: screen.queryByRole('progressbar'),
    }).toEqual({
      tokens: expect.anything(),
      meter: null,
    });
  });

  it('marks where the office compacts on the bar, for each limit that is on', () => {
    // Arrange
    const task = aTask({ usage: { used: 100_000, size: 1_000_000 } });
    const settings = {
      ...aSnapshot().settings,
      compaction: { ...DEFAULT_COMPACTION, midTurn: { enabled: false, tokens: 200_000 } },
    };

    // Act
    const { container } = renderWithOffice(<ContextMeter {...taskMeter(task)} />, {
      snapshot: aSnapshot({ staff: [ADA], tasks: [task], settings }),
    });

    // Assert
    expect(
      Array.from(container.querySelectorAll('[data-limit]')).map((tick) => [
        tick.getAttribute('data-limit'),
        (tick as HTMLElement).style.left,
      ]),
    ).toEqual([['between-turns', '15%']]);
  });

  it('lists the office’s compactions, newest first, and the cache share when the bar is opened', async () => {
    // Arrange
    const task = aTask({
      usage: { used: 41_000, size: 1_000_000 },
      cache: { read: 80, input: 100 },
      compactions: [
        { at: '2026-12-11T09:00:00.000Z', reason: 'between-turns', before: 352_000, after: 41_000 },
        { at: '2026-12-11T09:30:00.000Z', reason: 'mid-turn', before: 210_000, failed: true },
        { at: '2026-12-11T09:45:00.000Z', reason: 'mid-turn', before: 220_000 },
      ],
    });
    const { user } = renderPart(<ContextMeter {...taskMeter(task)} />, [task]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Context history' }));

    // Assert
    const history = await screen.findByRole('dialog', { name: 'Context history' });
    expect({
      rows: within(history)
        .getAllByRole('listitem')
        .map((row) => row.textContent?.replace(/^\d{1,2}:\d{2}( [AP]M)?/, 'HH:MM')),
      cache: within(history).getByText('80% from cache'),
    }).toEqual({
      rows: [
        'HH:MM · Mid-turn · Context compacted',
        'HH:MM · Mid-turn · Failed',
        'HH:MM · Between turns · 352K → 41K',
      ],
      cache: expect.anything(),
    });
  });

  it('says there were no compactions yet', async () => {
    // Arrange
    const task = aTask({ usage: { used: 41_000, size: 1_000_000 } });
    const { user } = renderPart(<ContextMeter {...taskMeter(task)} />, [task]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Context history' }));

    // Assert
    expect(await screen.findByText('No compactions yet.')).toBeTruthy();
  });

  it('shows nothing before the harness reports usage', () => {
    // Arrange
    const task = aTask();

    // Act
    renderPart(<ContextMeter {...taskMeter(task)} />, [task]);

    // Assert
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});

describe('FinishButton', () => {
  it('asks an idle lead to wrap up', async () => {
    // Arrange
    const task = aTask({ status: 'idle' });
    const { user, client } = renderPart(<FinishButton task={task} />, [task]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Finish' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'tasks.send', input: { taskId: 'task-1', text: FINISH_MESSAGE } },
    ]);
  });

  it('offers the floor director’s desk neither finish nor review: the director routes, never builds', () => {
    // Arrange
    const idle = aTask({ status: 'idle', desk: true });
    const packet = aTask({ id: 'task-2', status: 'idle', desk: true, review: REVIEW });

    // Act
    renderPart(
      <>
        <FinishButton task={idle} />
        <FinishButton task={packet} />
      </>,
      [idle, packet],
    );

    // Assert
    expect({
      finish: screen.queryByRole('button', { name: 'Finish' }),
      review: screen.queryByRole('link', { name: 'Review' }),
    }).toEqual({ finish: null, review: null });
  });

  it('opens the packet once the work is in review', () => {
    // Arrange
    const task = aTask({ status: 'idle', review: REVIEW });

    // Act
    renderPart(<FinishButton task={task} />, [task]);

    // Assert
    expect(screen.getByRole('link', { name: 'Review' }).getAttribute('href')).toBe(
      '/review?packet=task-1',
    );
  });

  it.each([
    ['a sub-task', aTask({ status: 'idle', parentTaskId: 'lead' })],
    ['a closed task', aTask({ status: 'closed', review: REVIEW })],
    ['a working task', aTask({ status: 'working' })],
    ['a followed pull request', aTask({ status: 'idle', following: { since: NOW } })],
  ])('shows nothing on %s', (_, task) => {
    // Arrange
    const tasks = [task];

    // Act
    renderPart(<FinishButton task={task} />, tasks);

    // Assert
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('HowItEnds', () => {
  it.each([
    ['how it ended', aTask({ outcome: 'kept' }), 'How it ends: kept as a branch.'],
    ['a packet in review', aTask({ review: REVIEW }), 'How it ends: its packet waits in Review.'],
    ['what comes', aTask(), 'How it ends: when Ada finishes, the work comes to Review.'],
    [
      'what comes when it finishes on its own',
      aTask({ finishOnItsOwn: true }),
      'How it ends: when Ada finishes, asks you nothing and the checks pass, the office accepts the work on its own; otherwise it comes to Review.',
    ],
    [
      'a pull request without an address',
      aTask({ following: { since: NOW } }),
      'How it ends: a pull request, followed until it merges.',
    ],
  ])('says %s', (_, task, text) => {
    // Arrange
    const tasks = [task];

    // Act
    renderPart(<HowItEnds task={task} person={ADA} />, tasks);

    // Assert
    expect(screen.getByText('How it ends:').parentElement?.textContent).toBe(text);
  });

  it('lets the user switch whether the task finishes on its own', async () => {
    // Arrange
    const task = aTask({ finishOnItsOwn: true });
    const { user, client } = renderPart(<HowItEnds task={task} person={ADA} />, [task]);

    // Act
    await user.click(screen.getByRole('switch', { name: 'Finish on its own' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'tasks.setFinishOnItsOwn', input: { taskId: 'task-1', on: false } },
    ]);
  });

  it('says why work that finishes on its own still waits on a floor with no checks, with a link to add them', () => {
    // Arrange
    const task = aTask({ finishOnItsOwn: true });

    // Act
    renderPart(<HowItEnds task={task} person={ADA} />, [task]);

    // Assert
    expect({
      note: screen.getByText('This floor has no checks yet.').parentElement?.textContent,
      link: screen.getByRole('link', { name: 'Add checks' }).getAttribute('href'),
    }).toEqual({
      note: 'This floor has no checks yet. Work finishes on its own only once a check passes, so until then it waits for you in Review. Add checks',
      link: '/floors/floor-1/rules?section=check',
    });
  });

  it('says nothing of checks once the floor has one, or when the task waits for the user anyway', () => {
    // Arrange
    const own = aTask({ finishOnItsOwn: true });
    const waits = aTask({ id: 'task-2' });

    // Act
    const { unmount } = renderPart(<HowItEnds task={own} person={ADA} />, [own], [aRule()]);
    const withCheck = screen.queryByText('This floor has no checks yet.');
    unmount();
    renderPart(<HowItEnds task={waits} person={ADA} />, [waits]);
    const notOwn = screen.queryByText('This floor has no checks yet.');

    // Assert
    expect({ withCheck, notOwn }).toEqual({ withCheck: null, notOwn: null });
  });

  it('says why a packet of a task that finishes on its own waits when the office ran no check on it', () => {
    // Arrange
    const task = aTask({ finishOnItsOwn: true, review: REVIEW });

    // Act
    renderPart(<HowItEnds task={task} person={ADA} />, [task], [aRule()]);

    // Assert
    expect({
      line: screen.getByText('How it ends:').parentElement?.textContent,
      note: screen.queryByText('This floor has no checks yet.'),
    }).toEqual({
      line: 'How it ends: its packet waits in Review.',
      note: expect.anything(),
    });
  });

  it('links a followed pull request', () => {
    // Arrange
    const task = aTask({ following: { since: NOW, url: 'https://git.example/pull/7' } });

    // Act
    renderPart(<HowItEnds task={task} person={ADA} />, [task]);

    // Assert
    expect(screen.getByRole('link', { name: 'Open pull request' }).getAttribute('href')).toBe(
      'https://git.example/pull/7',
    );
  });

  it('shows nothing on a sub-task', () => {
    // Arrange
    const task = aTask({ parentTaskId: 'lead' });

    // Act
    renderPart(<HowItEnds task={task} person={ADA} />, [task]);

    // Assert
    expect(screen.queryByText('How it ends:')).toBeNull();
  });
});
