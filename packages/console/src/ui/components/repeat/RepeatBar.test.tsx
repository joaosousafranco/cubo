import type { RepeatView, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { screen } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { RepeatBar, RepeatStatus, RepeatTag } from './RepeatBar';

const NOW = Date.parse('2026-12-11T10:00:00.000Z');

const REPEAT: RepeatView = {
  instruction: 'Check the inbox',
  everySeconds: 600,
  paused: false,
  runs: 2,
};

const repeating = (repeat: Partial<RepeatView> = {}, task: Partial<TaskView> = {}) =>
  aTask({ status: 'idle', ...task, repeat: { ...REPEAT, ...repeat } });

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

describe('RepeatBar', () => {
  afterEach(() => vi.useRealTimers());

  it('says how often the task repeats, what each round does, when the next is and how many ran', () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
    const nextRunAt = new Date(NOW + 95_500).toISOString();

    // Act
    renderWithOffice(
      <RepeatBar task={repeating({ nextRunAt, check: 'gh pr view 42' })} name="Ada" />,
    );

    // Assert
    expect(screen.getByRole('region', { name: 'Repeating task' }).textContent).toBe(
      'Repeats every 10 minutes · Ada decided to repeat itCheck the inboxChecks first: gh pr view 42next round in 1:36 · 2 rounds so farPauseRun now',
    );
  });

  it('counts one round, and shows nothing for a task that does not repeat or is closed', () => {
    // Act
    renderWithOffice(<RepeatBar task={repeating({ runs: 1 })} name="Ada" />);
    renderWithOffice(<RepeatBar task={aTask({ status: 'idle' })} name="Ada" />);
    renderWithOffice(<RepeatBar task={repeating({}, { status: 'closed' })} name="Ada" />);

    // Assert
    expect(
      screen.getAllByRole('region').map((bar) => bar.textContent?.includes('1 round so far')),
    ).toEqual([true]);
  });

  it('pauses, resumes and runs a round now', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const first = renderWithOffice(<RepeatBar task={repeating()} name="Ada" />, { client });
    await first.user.click(screen.getByRole('button', { name: 'Pause' }));
    await first.user.click(screen.getByRole('button', { name: 'Run now' }));
    first.unmount();

    // Act
    const { user } = renderWithOffice(<RepeatBar task={repeating({ paused: true })} name="Ada" />, {
      client,
    });
    await user.click(screen.getByRole('button', { name: 'Resume' }));

    // Assert
    expect(sent(client)).toEqual([
      ['tasks.repeatPause', { taskId: 'task-1', paused: true }],
      ['tasks.repeatRunNow', { taskId: 'task-1' }],
      ['tasks.repeatPause', { taskId: 'task-1', paused: false }],
    ]);
  });

  it('runs a round now only between turns', () => {
    // Act
    renderWithOffice(<RepeatBar task={repeating({}, { status: 'working' })} name="Ada" />);

    // Assert
    const runNow = screen.getByRole('button', { name: 'Run now' });
    expect([runNow.hasAttribute('disabled'), runNow.title]).toEqual([
      true,
      'A round starts only between turns',
    ]);
  });

  it('asks before it ends the repeat, and keeps it when told to', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderWithOffice(<RepeatBar task={repeating()} name="Ada" />, { client });
    await user.click(screen.getByRole('button', { name: 'Stop repeating' }));
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    const keptAsking = screen.queryByRole('group', {
      name: 'Stop repeating? The task stays open.',
    });
    await user.click(screen.getByRole('button', { name: 'Stop repeating' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Stop repeating' }));

    // Assert
    expect({ keptAsking, sent: sent(client), asking: screen.queryByRole('group') }).toEqual({
      keptAsking: null,
      sent: [['tasks.repeatStop', { taskId: 'task-1' }]],
      asking: null,
    });
  });

  it('asks no more once the stop is answered, even when refused', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['tasks.repeatStop'] = Fail(
      new OfficeFailure({ name: 'InvalidRepeatFailure', message: 'x' }),
    );
    const { user } = renderWithOffice(<RepeatBar task={repeating()} name="Ada" />, { client });
    await user.click(screen.getByRole('button', { name: 'Stop repeating' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Stop repeating' }));

    // Assert
    expect(screen.queryByRole('group')).toBeNull();
  });
});

describe('RepeatTag', () => {
  it('marks a repeating task in a list: how often, or paused; nothing for others', () => {
    // Act
    renderWithOffice(
      <>
        <RepeatTag task={repeating()} />
        <RepeatTag task={repeating({ paused: true })} />
        <RepeatTag task={aTask({ status: 'idle' })} />
      </>,
    );

    // Assert
    expect([
      screen.getByText('every 10 minutes').title,
      screen.getByText('paused').textContent,
    ]).toEqual(['Repeats every 10 minutes: Fix the VAT rounding', 'paused']);
  });
});

describe('RepeatStatus', () => {
  it('says where a person’s repeating task stands, and nothing for other tasks', () => {
    // Act
    const { container } = renderWithOffice(
      <>
        <RepeatStatus task={repeating({}, { status: 'working' })} />
        <RepeatStatus task={aTask({ status: 'idle' })} />
      </>,
    );

    // Assert
    expect(container.textContent).toBe('round running');
  });
});
