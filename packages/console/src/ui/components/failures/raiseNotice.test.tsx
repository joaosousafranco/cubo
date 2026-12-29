import { act, render, screen } from '@testing-library/react';
import { toast } from 'sonner';

import { Toaster } from '../primitives/sonner';
import { NOTICE_PAUSE_MS, raiseNotice } from './raiseNotice';

/** Longer than the 200 ms a notice takes to close, and what sonner draws on later ticks. */
const CLOSED_MS = 300;

/** In steps: an effect's own timer is only set once the `act` around the step before it ends. */
async function pass(ms: number) {
  for (let left = ms; left > 0; left -= 10)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(left, 10));
    });
}

async function say(key: string, message: string, times = 1) {
  act(() => {
    for (let each = 0; each < times; each += 1) raiseNotice(key, message);
  });
  await pass(20);
}

async function other(message: string) {
  act(() => {
    toast.info(message);
  });
  await pass(20);
}

const drawn = (message: string) =>
  screen.queryAllByText(message).map((text) => text.closest('li')!);
const state = (message: string) =>
  drawn(message).map((notice) => ({
    front: notice.dataset.front === 'true',
    visible: notice.dataset.visible === 'true',
    closing: notice.dataset.removed === 'true',
  }));
const IN_FRONT = { front: true, visible: true, closing: false };
const listed = (message: string) =>
  toast.getToasts().filter((each) => 'title' in each && each.title === message);
const ids = (message: string) => listed(message).map((each) => each.id);

describe('raiseNotice', () => {
  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: [
        'setTimeout',
        'clearTimeout',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'Date',
      ],
    });
    render(<Toaster closeButton toastOptions={{ closeButtonAriaLabel: 'Close' }} />);
    // What files that share this worker may still list.
    act(() => {
      toast.dismiss();
    });
    await pass(CLOSED_MS);
  });

  afterEach(async () => {
    act(() => {
      toast.dismiss();
    });
    await pass(CLOSED_MS);
  });

  describe('Behavior', () => {
    it('brings a repeat in front of the notices that hid the earlier one', async () => {
      // Arrange
      await say('hidden', 'Hidden one.');
      await other('First newer.');
      await other('Second newer.');
      await other('Third newer.');

      // Act
      await say('hidden', 'Hidden one.');
      await pass(CLOSED_MS);

      // Assert
      expect(state('Hidden one.')).toEqual([IN_FRONT]);
    });

    it('shows a repeat said while the earlier one is closing', async () => {
      // Arrange
      await say('closing', 'Closing one.');
      act(() => {
        screen.getByRole('button', { name: 'Close' }).click();
      });

      // Act
      await say('closing', 'Closing one.');
      await pass(CLOSED_MS);

      // Assert
      expect(state('Closing one.')).toEqual([IN_FRONT]);
    });

    it('shows a repeat said after the earlier one went by itself', async () => {
      // Arrange
      await say('timed', 'Timed one.');
      const first = ids('Timed one.');
      await pass(4000);

      // Act
      await say('timed', 'Timed one.');
      await pass(CLOSED_MS);

      // Assert
      expect({ state: state('Timed one.'), again: ids('Timed one.')[0] !== first[0] }).toEqual({
        state: [IN_FRONT],
        again: true,
      });
    });

    it('leaves a showing notice as it is until the pause is over, then raises it anew', async () => {
      // Arrange
      await say('showing', 'Showing one.');
      const first = ids('Showing one.');
      await pass(NOTICE_PAUSE_MS - 21);

      // Act
      act(() => raiseNotice('showing', 'Showing one.'));
      const before = ids('Showing one.');
      await pass(1);
      await say('showing', 'Showing one.');
      const after = ids('Showing one.');
      await pass(CLOSED_MS);

      // Assert
      expect({ before, anew: after[0] !== first[0], state: state('Showing one.') }).toEqual({
        before: first,
        anew: true,
        state: [IN_FRONT],
      });
    });

    it('keeps another notice on screen through 50 repeats in a row', async () => {
      // Arrange
      await other('Kept beside.');
      const raised = vi.spyOn(toast, 'dismiss');

      // Act
      await say('many', 'Many times.', 50);

      // Assert
      expect({
        repeated: state('Many times.'),
        other: state('Kept beside.'),
        closed: raised.mock.calls,
      }).toEqual({
        repeated: [IN_FRONT],
        other: [{ front: false, visible: true, closing: false }],
        closed: [],
      });
      raised.mockRestore();
    });

    it('does not raise again for its own notices taking turns on top of each other', async () => {
      // Arrange
      const messages = ['Turn A.', 'Turn B.', 'Turn C.', 'Turn D.'];
      const raised = vi.spyOn(toast, 'dismiss');

      // Act
      for (let turn = 0; turn < 10; turn += 1)
        for (const message of messages) act(() => raiseNotice(message, message));
      await pass(20);

      // Assert
      expect({
        counts: messages.map((each) => ids(each).length),
        closed: raised.mock.calls,
      }).toEqual({ counts: [1, 1, 1, 1], closed: [] });
      raised.mockRestore();
    });

    it('says the latest words of a key at once', async () => {
      // Arrange
      await say('words', 'Older words.');

      // Act
      await say('words', 'Newer words.');

      // Assert
      expect({ older: drawn('Older words.').length, newer: state('Newer words.') }).toEqual({
        older: 0,
        newer: [IN_FRONT],
      });
    });
  });
});
