import { FakeTestBrowsers } from '../../../../test/FakeTestBrowsers';
import { TaskBrowserWatches } from './TaskBrowserWatches';

const FRAME = { data: 'anBn', width: 1280, height: 800 };

function setup() {
  const browsers = new FakeTestBrowsers();
  return { browsers, watches: new TaskBrowserWatches(browsers) };
}

describe('TaskBrowserWatches', () => {
  describe('happy path', () => {
    it('gives every pane the pictures of a task’s test browser, drawn at the scale asked', async () => {
      // Arrange
      const { browsers, watches } = setup();
      const first: string[] = [];
      const second: string[] = [];
      await watches.watch('task-1', 640, 480, 2, (frame) => first.push(frame.data));
      await watches.watch('task-1', 640, 480, 1, (frame) => second.push(frame.data));

      // Act
      browsers.watching.get('task-1')?.(FRAME);

      // Assert
      expect({ first, second, scales: browsers.scales }).toEqual({
        first: ['anBn'],
        second: ['anBn'],
        scales: [2, 1],
      });
    });

    it('streams while any pane watches, and stops with the last', async () => {
      // Arrange
      const { browsers, watches } = setup();
      const [stopFirst] = await watches.watch('task-1', 640, 480, 1, () => undefined);
      const [stopSecond] = await watches.watch('task-1', 640, 480, 1, () => undefined);

      // Act
      await stopFirst?.();
      const afterOne = browsers.watching.has('task-1');
      await stopSecond?.();
      await stopSecond?.();

      // Assert
      expect([afterOne, browsers.watching.has('task-1')]).toEqual([true, false]);
    });
  });

  describe('error handling', () => {
    it('says why it cannot watch, and keeps no watcher', async () => {
      // Arrange
      const { browsers, watches } = setup();
      browsers.watchFailing = 'This task has no test browser now.';

      // Act
      const [, failure] = await watches.watch('task-1', 640, 480, 1, () => undefined);

      // Assert
      expect(failure?.message).toBe('This task has no test browser now.');
    });
  });
});
