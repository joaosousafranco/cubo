import { mock, Ok } from '@jsfsi-core/ts-crossplatform';

import { FakeTestBrowsers } from '../../../../test/FakeTestBrowsers';
import type { BrowserOpener, BrowserSource } from '../../models/Browser';
import { BrowserFailure } from '../../models/BrowserFailure';
import type { FloorBrowsers } from '../floor-browsers/FloorBrowsers';
import type { TaskTerminalAccess } from '../task-terminal-access/TaskTerminalAccess';
import { SidePaneTestBrowsers } from './SidePaneTestBrowsers';

function setup(seated = true) {
  const inner = new FakeTestBrowsers();
  const followed: [string, string, string, BrowserOpener, BrowserSource][] = [];
  const released: string[] = [];
  const sidePane = mock<FloorBrowsers>({
    follow: async (
      floorId: string,
      key: string,
      endpoint: string,
      openedBy: BrowserOpener,
      from: BrowserSource,
    ) => {
      followed.push([floorId, key, endpoint, openedBy, from]);
      return Ok(undefined);
    },
    release: async (key: string) => {
      released.push(key);
    },
  });
  const seats = mock<TaskTerminalAccess>({
    seat: async () => (seated ? { floorId: 'floor-1', name: 'Ada', cwd: '/work' } : undefined),
  });
  const browsers = new SidePaneTestBrowsers(inner, sidePane, seats);
  return { inner, followed, released, browsers };
}

const ADA = { kind: 'agent', taskId: 'task-1', name: 'Ada' } as const;

describe('SidePaneTestBrowsers', () => {
  it('shows a task’s test browser in its floor’s side pane, tagged with its agent, until it closes', async () => {
    // Arrange
    const { browsers, inner, followed, released } = setup();

    // Act
    const [browser] = await browsers.open({ floorId: 'floor-1', taskId: 'task-1' });
    await browsers.close('task-1');

    // Assert
    expect({ endpoint: browser?.endpoint, followed, released, closed: inner.closed }).toEqual({
      endpoint: 'ws://task-1',
      followed: [['floor-1', 'test-browser:task-1', 'ws://task-1', ADA, 'testBrowser']],
      released: ['test-browser:task-1'],
      closed: ['task-1'],
    });
  });

  it('passes on a browser that would not start, showing nothing', async () => {
    // Arrange
    const { browsers, inner, followed } = setup();
    inner.failing = 'No Chrome';

    // Act
    const [, failure] = await browsers.open({ floorId: 'floor-1', taskId: 'task-1' });

    // Assert
    expect({ failure, followed }).toEqual({
      failure: new BrowserFailure('No Chrome'),
      followed: [],
    });
  });

  it('shows a run of the project’s tests while it runs, and tells whoever asked where its browser is', async () => {
    // Arrange
    const { browsers, inner, followed, released } = setup();
    inner.runBrowser = 'ws://run';
    const heard: string[] = [];

    // Act
    const [report] = await browsers.runTests('task-1', '/work', ['e2e'], (endpoint) =>
      heard.push(endpoint),
    );
    await browsers.runTests('task-1', '/work', []);

    // Assert
    expect({ report, heard, followed: followed.map((f) => f.slice(1, 3)), released }).toEqual({
      report: { exitCode: 0, output: '3 passed (2.1s)' },
      heard: ['ws://run'],
      followed: [
        ['test-run:task-1', 'ws://run'],
        ['test-run:task-1', 'ws://run'],
      ],
      released: ['test-run:task-1', 'test-run:task-1'],
    });
  });

  it('shows nothing for a task that has no seat on a floor', async () => {
    // Arrange
    const { browsers, followed } = setup(false);

    // Act
    await browsers.open({ floorId: 'floor-1', taskId: 'task-1' });

    // Assert
    expect(followed).toEqual([]);
  });

  it('passes watching and closing everything on to the test browsers', async () => {
    // Arrange
    const { browsers, inner } = setup();
    const onFrame = () => undefined;

    // Act
    const [, failure] = await browsers.watch('task-1', 800, 600, 1, onFrame);
    const watching = inner.watching.has('task-1');
    await browsers.unwatch('task-1');
    await browsers.closeAll();

    // Assert
    expect({ failure, watching, after: inner.watching.size, closedAll: inner.closedAll }).toEqual({
      failure: undefined,
      watching: true,
      after: 0,
      closedAll: 1,
    });
  });
});
