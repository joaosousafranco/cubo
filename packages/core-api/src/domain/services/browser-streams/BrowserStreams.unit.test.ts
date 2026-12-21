import { type Failure, mock, type Result } from '@jsfsi-core/ts-crossplatform';
import { aFloor } from '../../../../test/builders';
import { FakeBrowserEngines } from '../../../../test/FakeBrowserEngines';
import { FakeTestBrowsers } from '../../../../test/FakeTestBrowsers';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds } from '../../../../test/TestSystem';
import type { OfficeDataFolder } from '../../../app/office-data-folder/OfficeDataFolder';
import type { BrowserFrame } from '../../models/Browser';
import { BrowserFailure } from '../../models/BrowserFailure';
import { BrowserTabNotFoundFailure } from '../../models/BrowserTabNotFoundFailure';
import type { Floor } from '../../models/Floor';
import { FloorBrowsers } from '../floor-browsers/FloorBrowsers';
import { TaskBrowserWatches } from '../task-browser-watches/TaskBrowserWatches';
import { BrowserStreams } from './BrowserStreams';

const models = new TestModels();

const SIZE = { width: 800, height: 600, scale: 2 };
async function ok<T>(result: Promise<Result<T, Failure>>): Promise<T> {
  const [value] = await result;
  if (!value) throw new Error('Expected the stream to open.');
  return value;
}

const frame = (data: string): BrowserFrame => ({ data, width: 800, height: 600 });

async function setup() {
  const engines = new FakeBrowserEngines();
  const testBrowsers = new FakeTestBrowsers();
  const floorBrowsers = new FloorBrowsers(
    new InMemoryRepository<Floor>([aFloor()]),
    engines,
    new RecordingEvents(),
    new SequentialIds(),
    new FixedClock(),
    mock<OfficeDataFolder>({
      floorPath: (floorId: string, ...segments: string[]) =>
        `/data/floors/${[floorId, ...segments].join('/')}`,
    }),
    models.browser,
  );
  await floorBrowsers.start('floor-1', { kind: 'you' });
  const streams = new BrowserStreams(
    floorBrowsers,
    new TaskBrowserWatches(testBrowsers),
    models.officeTools,
  );
  const log: string[] = [];
  const sink = {
    frame: (next: BrowserFrame) => log.push(next.data),
    ended: () => log.push('ended'),
  };
  return { engines, testBrowsers, streams, log, sink, floorBrowsers };
}

describe('BrowserStreams', () => {
  describe('happy path', () => {
    it('streams a floor tab, one picture at a time until the pane shows it', async () => {
      // Arrange
      const { engines, streams, log, sink } = await setup();
      const watch = await ok(streams.open('web-1', SIZE, sink));
      const page = engines.page();

      // Act
      page.draw(frame('one'));
      page.draw(frame('two'));
      page.draw(frame('three'));
      const before = [...log];
      watch.shown();

      // Assert
      expect({ before, log, calls: page.calls }).toEqual({
        before: ['one'],
        log: ['one', 'three'],
        calls: ['watch 800x600@2'],
      });
    });

    it('streams a task’s test browser by its name', async () => {
      // Arrange
      const { testBrowsers, streams, log, sink } = await setup();
      const name = models.officeTools.testBrowserTabId('task-1');

      // Act
      const [watch, failure] = await streams.open(name, SIZE, sink);
      testBrowsers.watching.get('task-1')?.(frame('shot'));
      await watch.close();

      // Assert
      expect([failure, log, testBrowsers.watching.has('task-1')]).toEqual([
        undefined,
        ['shot'],
        false,
      ]);
    });

    it('draws at the new size without a gap in the pictures', async () => {
      // Arrange
      const { engines, streams, log, sink } = await setup();
      const watch = await ok(streams.open('web-1', SIZE, sink));
      const page = engines.page();

      // Act
      const [, failure] = await watch.resize({ width: 400, height: 300, scale: 1 });
      watch.shown();
      page.draw(frame('after'));

      // Assert
      expect({ failure, log, calls: page.calls }).toEqual({
        failure: undefined,
        log: ['after'],
        calls: ['watch 800x600@2', 'watch 400x300@1'],
      });
    });

    it('passes the reader’s input to a floor tab and ignores it on a test browser', async () => {
      // Arrange
      const { engines, streams, sink } = await setup();
      const floor = await ok(streams.open('web-1', SIZE, sink));
      const test = await ok(
        streams.open(models.officeTools.testBrowserTabId('task-1'), SIZE, sink),
      );
      const typed = { kind: 'text', text: 'hi' } as const;

      // Act
      const [, floorFailure] = await floor.input(typed);
      const [, testFailure] = await test.input(typed);

      // Assert
      expect([floorFailure, testFailure, engines.page().inputs]).toEqual([
        undefined,
        undefined,
        [typed],
      ]);
    });

    it('stops the page’s pictures once, with the last pane, and sends nothing after', async () => {
      // Arrange
      const { engines, streams, log, sink } = await setup();
      const watch = await ok(streams.open('web-1', SIZE, sink));
      const page = engines.page();

      // Act
      await watch.close();
      await watch.close();
      page.draw(frame('late'));
      const [, resized] = await watch.resize(SIZE);

      // Assert
      expect({ log, resized, calls: page.calls }).toEqual({
        log: [],
        resized: undefined,
        calls: ['watch 800x600@2', 'unwatch'],
      });
    });

    it('lets go of the new size when the pane closes while it resizes', async () => {
      // Arrange
      const { engines, streams, sink } = await setup();
      const watch = await ok(streams.open('web-1', SIZE, sink));

      // Act
      const resizing = watch.resize({ width: 1, height: 1, scale: 1 });
      await watch.close();
      await resizing;

      // Assert
      expect(engines.page().calls.at(-1)).toBe('unwatch');
    });

    it('tells the pane when its tab closes', async () => {
      // Arrange
      const { streams, log, sink, floorBrowsers } = await setup();
      await streams.open('web-1', SIZE, sink);

      // Act
      await floorBrowsers.close('web-1');

      // Assert
      expect(log).toEqual(['ended']);
    });
  });

  describe('error handling', () => {
    it('fails for a tab it does not know', async () => {
      // Arrange
      const { streams, sink } = await setup();

      // Act
      const [, failure] = await streams.open('nope', SIZE, sink);

      // Assert
      expect(failure).toEqual(new BrowserTabNotFoundFailure('nope'));
    });

    it('fails for a task with no test browser', async () => {
      // Arrange
      const { testBrowsers, streams, sink } = await setup();
      testBrowsers.watchFailing = 'This task has no test browser now.';

      // Act
      const [, failure] = await streams.open(models.officeTools.testBrowserTabId('t'), SIZE, sink);

      // Assert
      expect(failure).toEqual(new BrowserFailure('This task has no test browser now.'));
    });

    it('says why a resize failed', async () => {
      // Arrange
      const { engines, streams, sink } = await setup();
      const watch = await ok(streams.open('web-1', SIZE, sink));
      engines.page().failing = 'No';

      // Act
      const [, failure] = await watch.resize(SIZE);

      // Assert
      expect(failure).toEqual(new BrowserFailure('No'));
    });
  });
});
