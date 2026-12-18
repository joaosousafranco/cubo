import { act } from '@testing-library/react';
import { toast } from 'sonner';

import { aNotice, aSnapshot, aTask } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { NoticeToasts } from './NoticeToasts';

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

type ToastOptions = {
  readonly onDismiss?: () => void;
  readonly action?: { readonly label: string; readonly onClick: () => void };
};

function optionsOf(call: readonly unknown[] | undefined): ToastOptions {
  const options = call?.[1];
  if (typeof options !== 'object' || options === null) throw new Error('The toast had no options.');
  return options;
}

const NEEDS = {
  kind: 'needsYou',
  taskId: 'task-1',
  title: 'Fix the VAT rounding',
  staffId: 'staff-1',
  question: 'Which rate?',
} as const;

describe('NoticeToasts', () => {
  beforeEach(() => vi.clearAllMocks());

  it('toasts a notice that needs you; opening it reads it and opens its task', () => {
    // Arrange
    const { client } = renderWithOffice(<NoticeToasts />, {
      snapshot: aSnapshot({ tasks: [aTask()] }),
    });

    // Act
    act(() => client.emit({ type: 'notice', notice: aNotice(NEEDS) }));
    const [call] = vi.mocked(toast.warning).mock.calls;
    act(() => optionsOf(call).action?.onClick());

    // Assert
    expect({ call, commands: client.commands, location: locationSpy.current }).toEqual({
      call: [
        'Ada needs your reply',
        expect.objectContaining({
          id: 'n-1',
          description: 'Which rate?',
          duration: 7000,
          closeButton: true,
          action: expect.objectContaining({ label: 'Open' }),
        }),
      ],
      commands: [{ name: 'notices.markRead', input: { ids: ['n-1'] } }],
      location: '/?person=staff-1&task=task-1',
    });
  });

  it('opens the task its notice came before, and the person as last known when they left meanwhile', () => {
    // Arrange
    const { client } = renderWithOffice(<NoticeToasts />);
    act(() => client.emit({ type: 'notice', notice: aNotice(NEEDS) }));
    act(() => client.emit({ type: 'notice', notice: aNotice(NEEDS, { id: 'n-2' }) }));
    const [first, second] = vi.mocked(toast.warning).mock.calls;

    // Act
    act(() => client.emit({ type: 'tasks', tasks: [aTask()] }));
    act(() => optionsOf(first).action?.onClick());
    const withTask = locationSpy.current;
    act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot({ staff: [], tasks: [] }) }));
    act(() => optionsOf(second).action?.onClick());

    // Assert
    expect({ withTask, gone: locationSpy.current }).toEqual({
      withTask: '/?person=staff-1&task=task-1',
      gone: '/?person=staff-1',
    });
  });

  it('reads a notice whose toast is closed, and keeps a failure up longer', () => {
    // Arrange
    const { client } = renderWithOffice(<NoticeToasts />);

    // Act
    act(() =>
      client.emit({
        type: 'notice',
        notice: aNotice(
          { kind: 'taskFailed', taskId: 'gone', title: 'Fix', message: 'It broke.' },
          { id: 'n-7' },
        ),
      }),
    );
    const [call] = vi.mocked(toast.error).mock.calls;
    act(() => optionsOf(call).onDismiss?.());

    // Assert
    expect({ call, commands: client.commands }).toEqual({
      call: [
        '“Fix” failed',
        expect.objectContaining({ description: 'It broke.', duration: 10000 }),
      ],
      commands: [{ name: 'notices.markRead', input: { ids: ['n-7'] } }],
    });
    expect(optionsOf(call).action).toBeUndefined();
  });

  it('keeps an update out of the way: it waits, unread, in the attention center', () => {
    // Arrange
    const { client } = renderWithOffice(<NoticeToasts />, {
      snapshot: aSnapshot({ tasks: [aTask()] }),
    });

    // Act
    act(() => client.emit({ type: 'notice', notice: aNotice() }));

    // Assert
    expect({ info: vi.mocked(toast.info).mock.calls, commands: client.commands }).toEqual({
      info: [],
      commands: [],
    });
  });

  it('toasts a notice that needs you without a description when it says nothing more', () => {
    // Arrange
    const { client } = renderWithOffice(<NoticeToasts />);

    // Act
    act(() => client.emit({ type: 'notice', notice: aNotice({ ...NEEDS, question: '' }) }));

    // Assert
    expect(optionsOf(vi.mocked(toast.warning).mock.calls[0])).not.toHaveProperty('description');
  });
});
