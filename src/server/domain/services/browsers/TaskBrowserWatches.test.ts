import { FakeTestBrowsers } from '../../../test/FakeTestBrowsers';
import { RecordingEvents } from '../../../test/TestSystem';
import { TaskBrowserWatches } from './TaskBrowserWatches';

const FRAME = { data: 'anBn', width: 1280, height: 800 };

function setup() {
  const browsers = new FakeTestBrowsers();
  const events = new RecordingEvents();
  let now = 1000;
  const watches = new TaskBrowserWatches(browsers, events, 125, () => now);
  return { browsers, events, watches, later: (ms: number) => (now += ms) };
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
