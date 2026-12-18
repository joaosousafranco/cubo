import { FakeTestBrowsers } from '../../../../test/FakeTestBrowsers';
import { TestModels } from '../../../../test/TestModels';
import { RecordingEvents } from '../../../../test/TestSystem';
import { TaskBrowserWatches, TEST_FRAME_INTERVAL_MS } from './TaskBrowserWatches';

const models = new TestModels();

const FRAME = { data: 'anBn', width: 1280, height: 800 };

class TimedBrowserWatches extends TaskBrowserWatches {
  time = 1000;

  protected override now(): number {
    return this.time;
  }
}

function setup() {
  const browsers = new FakeTestBrowsers();
  const events = new RecordingEvents();
  const watches = new TimedBrowserWatches(browsers, events, models.officeTools);
  return { browsers, events, watches, later: (ms: number) => (watches.time += ms) };
}

describe('TaskBrowserWatches', () => {
  it('sends a task’s test browser’s pictures under its own name, no more often than the interval', async () => {
    // Arrange
    const { browsers, events, watches, later } = setup();

    // Act
    const [, failure] = await watches.watch('task-1', 640, 480);
    browsers.watching.get('task-1')?.(FRAME);
    later(200);
    browsers.watching.get('task-1')?.({ ...FRAME, data: 'next' });

    // Assert
    expect([failure, events.ofType('browser.frame')]).toEqual([
      undefined,
      [
        { type: 'browser.frame', tabId: 'task:task-1', frame: FRAME },
        { type: 'browser.frame', tabId: 'task:task-1', frame: { ...FRAME, data: 'next' } },
      ],
    ]);
  });

  it('spaces pictures by the wall clock', async () => {
    // Arrange
    vi.useFakeTimers();
    const browsers = new FakeTestBrowsers();
    const events = new RecordingEvents();
    const watches = new TaskBrowserWatches(browsers, events, models.officeTools);
    await watches.watch('task-1', 640, 480);

    // Act
    browsers.watching.get('task-1')?.(FRAME);
    browsers.watching.get('task-1')?.({ ...FRAME, data: 'next' });
    const before = events.ofType('browser.frame').length;
    vi.advanceTimersByTime(TEST_FRAME_INTERVAL_MS);
    vi.useRealTimers();

    // Assert
    expect([before, events.ofType('browser.frame').map((event) => event.frame.data)]).toEqual([
      1,
      ['anBn', 'next'],
    ]);
  });

  it('streams while any pane watches, and stops with the last', async () => {
    // Arrange
    const { browsers, watches } = setup();
    await watches.watch('task-1', 640, 480);
    await watches.watch('task-1', 640, 480);

    // Act
    await watches.unwatch('task-1');
    const afterOne = browsers.watching.has('task-1');
    await watches.unwatch('task-1');
    await watches.unwatch('task-1');

    // Assert
    expect([afterOne, browsers.watching.has('task-1')]).toEqual([true, false]);
  });

  it('says why it cannot watch', async () => {
    // Arrange
    const { browsers, watches } = setup();
    browsers.watchFailing = 'This task has no test browser now.';

    // Act
    const [, failure] = await watches.watch('task-1', 640, 480);

    // Assert
    expect(failure?.message).toBe('This task has no test browser now.');
  });
});
