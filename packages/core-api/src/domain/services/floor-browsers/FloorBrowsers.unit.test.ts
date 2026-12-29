import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor } from '../../../../test/builders';
import { FakeBrowserEngines, FakeBrowserPage } from '../../../../test/FakeBrowserEngines';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import type { OfficeDataFolder } from '../../../app/office-data-folder/OfficeDataFolder';
import { BrowserFailure } from '../../models/BrowserFailure';
import { BrowserTabNotFoundFailure } from '../../models/BrowserTabNotFoundFailure';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { FloorBrowsers } from './FloorBrowsers';

const models = new TestModels();

const YOU = { kind: 'you' } as const;
const FRAME = { data: 'anBn', width: 800, height: 600 };

const noWatcher = { frame: () => undefined, ended: () => undefined };

function setup() {
  const floors = new InMemoryRepository<Floor>([aFloor(), aFloor({ id: 'floor-2' })]);
  const engines = new FakeBrowserEngines();
  const events = new RecordingEvents();
  const browsers = new FloorBrowsers(
    floors,
    engines,
    events,
    new SequentialIds(),
    new FixedClock(),
    mock<OfficeDataFolder>({
      floorPath: (floorId: string, ...segments: string[]) =>
        `/data/floors/${[floorId, ...segments].join('/')}`,
    }),
    models.browser,
  );
  return { floors, engines, events, browsers };
}

describe('FloorBrowsers', () => {
  describe('start', () => {
    it('keeps a floor’s browser profile in its floor folder', async () => {
      // Arrange
      const { browsers, engines } = setup();

      // Act
      await browsers.start('floor-1', YOU, 'localhost:3000');

      // Assert
      expect(engines.last.profileDir).toBe('/data/floors/floor-1/browser');
    });

    it('opens a tab at the address', async () => {
      // Arrange
      const { browsers, engines, events } = setup();

      // Act
      const [tab] = await browsers.start('floor-1', YOU, 'localhost:3000');

      // Assert
      expect({
        tab,
        url: engines.page().url,
        listed: browsers.list('floor-1'),
        changed: events.ofType('office.changed').length,
      }).toEqual({
        tab: {
          id: 'web-1',
          floorId: 'floor-1',
          number: 1,
          title: 'http://localhost:3000',
          url: 'http://localhost:3000',
          openedBy: YOU,
          createdAt: TEST_NOW,
        },
        url: 'http://localhost:3000',
        listed: [tab],
        changed: 1,
      });
    });

    it('opens a blank tab by default, and shares one browser per floor', async () => {
      // Arrange
      const { browsers, engines } = setup();
      const opening = browsers.start('floor-1', YOU);

      // Act
      await Promise.all([opening, browsers.start('floor-1', YOU)]);
      await browsers.start('floor-2', YOU);

      // Assert
      expect({
        engines: engines.launched.map((engine) => [
          engine.profileDir,
          engine.pages.map((page) => page.url),
        ]),
        numbers: browsers.list().map((tab) => [tab.floorId, tab.number]),
        second: browsers.numbered('floor-1', 2)?.id,
        none: browsers.numbered('floor-2', 2),
      }).toEqual({
        engines: [
          ['/data/floors/floor-1/browser', ['about:blank', 'about:blank']],
          ['/data/floors/floor-2/browser', ['about:blank']],
        ],
        numbers: [
          ['floor-1', 1],
          ['floor-1', 2],
          ['floor-2', 1],
        ],
        second: 'web-2',
        none: undefined,
      });
    });

    it('refuses a floor it does not know, and passes on a storage failure', async () => {
      // Arrange
      const { browsers, floors } = setup();
      const [, unknown] = await browsers.start('nowhere', YOU);
      floors.failOn('get', new StorageFailure('disk'));

      // Act
      const [, storage] = await browsers.start('floor-1', YOU);

      // Assert
      expect([unknown, storage]).toEqual([
        new FloorNotFoundFailure('nowhere'),
        new StorageFailure('disk'),
      ]);
    });

    it('says when Chrome would not start, and tries again next time', async () => {
      // Arrange
      const { browsers, engines } = setup();
      engines.failing = 'No Chrome';
      const [, failure] = await browsers.start('floor-1', YOU);
      engines.failing = undefined;

      // Act
      const [tab] = await browsers.start('floor-1', YOU);

      // Assert
      expect([failure, tab?.number, engines.launched.length]).toEqual([
        new BrowserFailure('No Chrome'),
        1,
        1,
      ]);
    });

    it('says when the page would not open', async () => {
      // Arrange
      const { browsers, engines } = setup();
      await browsers.start('floor-1', YOU);
      engines.last.failing = 'Too many tabs';

      // Act
      const [, failure] = await browsers.start('floor-1', YOU);

      // Assert
      expect([failure, browsers.list().length]).toEqual([new BrowserFailure('Too many tabs'), 1]);
    });
  });

  describe('a tab', () => {
    it('goes to an address, back, forward, reloads, takes input, runs scripts and takes pictures', async () => {
      // Arrange
      const { browsers, engines } = setup();
      await browsers.start('floor-1', YOU);
      const click = {
        kind: 'mouse',
        type: 'mousePressed',
        x: 1,
        y: 2,
        button: 'left',
        clickCount: 1,
        modifiers: 0,
      } as const;

      // Act
      const results = [
        await browsers.navigate('web-1', 'example.com'),
        await browsers.back('web-1'),
        await browsers.forward('web-1'),
        await browsers.reload('web-1'),
        await browsers.input('web-1', click),
        await browsers.evaluate('web-1', 'document.title'),
        await browsers.inspect('web-1', 'location.href'),
        await browsers.screenshot('web-1'),
        await browsers.holdFocus('web-1'),
      ];

      // Assert
      expect({ results: results.map(([value]) => value), calls: engines.page().calls }).toEqual({
        results: [
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          'value',
          'value',
          'cG5n',
          undefined,
        ],
        calls: [
          'navigate https://example.com',
          'back',
          'forward',
          'reload',
          'input mouse',
          'evaluate document.title',
          'inspect location.href',
          'screenshot',
          'holdFocus',
        ],
      });
    });

    it.each([
      ['navigate', (b: FloorBrowsers) => b.navigate('nope', 'x')],
      ['back', (b: FloorBrowsers) => b.back('nope')],
      ['forward', (b: FloorBrowsers) => b.forward('nope')],
      ['reload', (b: FloorBrowsers) => b.reload('nope')],
      ['input', (b: FloorBrowsers) => b.input('nope', { kind: 'text', text: 'x' })],
      ['evaluate', (b: FloorBrowsers) => b.evaluate('nope', '1')],
      ['inspect', (b: FloorBrowsers) => b.inspect('nope', '1')],
      ['screenshot', (b: FloorBrowsers) => b.screenshot('nope')],
      ['holdFocus', (b: FloorBrowsers) => b.holdFocus('nope')],
      ['watch', (b: FloorBrowsers) => b.watch('nope', 1, 1, 1, noWatcher)],
      ['close', (b: FloorBrowsers) => b.close('nope')],
    ])('refuses %s for a tab it does not know', async (_name, act) => {
      // Arrange
      const { browsers } = setup();

      // Act
      const [, failure] = await act(browsers);

      // Assert
      expect(failure).toEqual(new BrowserTabNotFoundFailure('nope'));
    });

    it('follows the page’s title and address, keeping the address as title when it has none', async () => {
      // Arrange
      const { browsers, engines, events } = setup();
      await browsers.start('floor-1', YOU);
      const page = engines.page();
      engines.last.events.changed(page, { title: 'Orders', url: 'http://localhost/orders' });
      engines.last.events.changed(page, { title: 'Orders', url: 'http://localhost/orders' });

      // Act
      engines.last.events.changed(page, { title: '', url: 'http://localhost/empty' });
      engines.last.events.changed(new FakeBrowserPage('unknown', 'y'), { title: 'x', url: 'y' });

      // Assert
      expect([
        browsers.list()[0]?.title,
        browsers.list()[0]?.url,
        events.ofType('office.changed').length,
      ]).toEqual(['http://localhost/empty', 'http://localhost/empty', 3]);
    });

    it('turns a pop-up into a tab opened by whoever opened its page, and drops a page that closed', async () => {
      // Arrange
      const { browsers, engines } = setup();
      await browsers.start('floor-1', { kind: 'agent', taskId: 'task-1', name: 'Ada' });
      engines.last.popup(engines.page(0), 'https://login.example.com');

      // Act
      engines.last.events.closed(engines.page(0));
      engines.last.events.closed(engines.page(0));
      engines.last.popup(undefined, 'about:blank');
      engines.last.events.opened(
        new FakeBrowserPage('stray', 'about:blank'),
        new FakeBrowserPage('gone', 'x'),
        {
          title: 'Stray',
          url: 'about:blank',
        },
      );

      // Assert
      expect(browsers.list().map((tab) => [tab.number, tab.title, tab.openedBy.kind])).toEqual([
        [2, 'https://login.example.com', 'agent'],
        [3, 'about:blank', 'you'],
        [4, 'Stray', 'you'],
      ]);
    });

    it('closes a tab and its page', async () => {
      // Arrange
      const { browsers, engines, events } = setup();
      await browsers.start('floor-1', YOU);

      // Act
      const [, failure] = await browsers.close('web-1');

      // Assert
      expect([
        failure,
        engines.page().closed,
        browsers.list(),
        events.ofType('office.changed').length,
      ]).toEqual([undefined, true, [], 2]);
    });
  });

  describe('holding', () => {
    const SCRIPTS = () => ({ says: 's', top: 't', other: 'o', release: 'r' });

    it('holds a tab once at a time: the next waits until it is released', async () => {
      // Arrange
      const { browsers, engines } = setup();
      const [tab] = await browsers.start('floor-1', YOU);
      const [first] = await browsers.hold(tab!.id, SCRIPTS, () => undefined);
      let second = false;

      // Act
      const next = browsers
        .hold(tab!.id, SCRIPTS, () => undefined)
        .then((held) => {
          second = true;
          return held;
        });
      await new Promise((resolve) => setImmediate(resolve));
      const early = second;
      await first!.release();
      const [held] = await next;
      await held!.release();

      // Assert
      expect([early, engines.page().calls]).toEqual([
        false,
        ['hold', 'release', 'hold', 'release'],
      ]);
    });

    it('says of a hold what its page says of it', async () => {
      // Arrange
      const { browsers, engines } = setup();
      const [tab] = await browsers.start('floor-1', YOU);
      const [held] = await browsers.hold(tab!.id, SCRIPTS, () => undefined);
      const whole = held!.intact();
      engines.page().intact = () => false;

      // Act
      const after = held!.intact();
      await held!.release();

      // Assert
      expect([whole, after]).toEqual([true, false]);
    });

    it('lets the next one in after a hold that could not be made, and holds no tab that is gone', async () => {
      // Arrange
      const { browsers, engines } = setup();
      const [tab] = await browsers.start('floor-1', YOU);
      engines.page().unholdable = 'no';

      // Act
      const [, failed] = await browsers.hold(tab!.id, SCRIPTS, () => undefined);
      engines.page().unholdable = undefined;
      const [held] = await browsers.hold(tab!.id, SCRIPTS, () => undefined);
      await held!.release();
      const [, gone] = await browsers.hold('web-9', SCRIPTS, () => undefined);

      // Assert
      expect([failed, held === undefined, gone]).toEqual([
        new BrowserFailure('no'),
        false,
        new BrowserTabNotFoundFailure('web-9'),
      ]);
    });
  });

  describe('watching', () => {
    it('gives every watcher the pictures, draws at the newest size asked, and stops with the last', async () => {
      // Arrange
      const { browsers, engines } = setup();
      await browsers.start('floor-1', YOU);
      const first: string[] = [];
      const second: string[] = [];
      const [stopFirst] = await browsers.watch('web-1', 800, 600, 1, {
        ...noWatcher,
        frame: (frame) => first.push(frame.data),
      });
      const [stopSecond] = await browsers.watch('web-1', 400, 300, 2, {
        ...noWatcher,
        frame: (frame) => second.push(frame.data),
      });
      const page = engines.page();

      // Act
      page.draw({ ...FRAME, data: 'one' });
      await stopFirst?.();
      page.draw({ ...FRAME, data: 'two' });
      await stopSecond?.();
      await stopSecond?.();
      page.draw({ ...FRAME, data: 'three' });

      // Assert
      expect({ first, second, calls: page.calls }).toEqual({
        first: ['one'],
        second: ['one', 'two'],
        calls: ['watch 800x600@1', 'watch 400x300@2', 'unwatch'],
      });
    });

    it('lets go of a watcher whose page could not be watched', async () => {
      // Arrange
      const { browsers, engines } = setup();
      await browsers.start('floor-1', YOU);
      engines.page().failing = 'No';

      // Act
      const [, failure] = await browsers.watch('web-1', 1, 1, 1, noWatcher);

      // Assert
      expect([failure, engines.page().calls]).toEqual([
        new BrowserFailure('No'),
        ['watch 1x1@1', 'unwatch'],
      ]);
    });

    it('tells the watchers when their tab closes, and sends nothing after', async () => {
      // Arrange
      const { browsers, engines } = setup();
      await browsers.start('floor-1', YOU);
      const log: string[] = [];
      await browsers.watch('web-1', 800, 600, 1, {
        frame: (frame) => log.push(frame.data),
        ended: () => log.push('ended'),
      });
      const page = engines.page();

      // Act
      await browsers.close('web-1');
      page.draw(FRAME);

      // Assert
      expect(log).toEqual(['ended']);
    });
  });

  describe('what lies under a point', () => {
    it('asks the tab’s page, and says when the tab is not there', async () => {
      // Arrange
      const { browsers, engines } = setup();
      const [tab] = await browsers.start('floor-1', YOU);
      engines.page().under = 'frame';

      // Act
      const found = [await browsers.beneath(tab!.id, 1, 2), await browsers.beneath('gone', 1, 2)];

      // Assert
      expect(found).toEqual([Ok('frame'), Fail(new BrowserTabNotFoundFailure('gone'))]);
    });
  });

  describe('dialogs', () => {
    it('gives the dialogs of a tab’s page, and none for a tab that is not there', async () => {
      // Arrange
      const { browsers, engines } = setup();
      const [tab] = await browsers.start('floor-1', YOU);
      const dialog = { kind: 'alert' as const, message: 'Hi', dismissed: true };
      engines.page().dialogs.push(dialog);

      // Act
      const taken = [browsers.takeDialogs(tab!.id), browsers.takeDialogs('gone')];

      // Assert
      expect(taken).toEqual([[dialog], []]);
    });
  });

  describe('following an agent’s Playwright browser', () => {
    const ADA = { kind: 'agent', taskId: 'task-1', name: 'Ada' } as const;

    it('shows its pages, and those it opens, as tabs of the floor tagged with the agent, beside the floor’s own', async () => {
      // Arrange
      const { browsers, engines } = setup();
      engines.pagesAt.set('ws://test', ['http://localhost:3000/']);
      await browsers.start('floor-1', YOU);

      // Act
      const [, failure] = await browsers.follow(
        'floor-1',
        'test-browser:task-1',
        'ws://test',
        ADA,
        'testBrowser',
      );
      const followed = engines.followed[0]!;
      const opened = followed.popup(undefined, 'http://localhost:3000/cart');
      followed.events.changed(opened, { title: 'Cart', url: 'http://localhost:3000/cart' });
      followed.events.changed(followed.pages[0]!, { title: '', url: 'http://localhost:3000/' });

      // Assert
      expect({
        failure,
        tabs: browsers
          .list('floor-1')
          .map((tab) => [tab.number, tab.title, tab.openedBy.kind, tab.from]),
      }).toEqual({
        failure: undefined,
        tabs: [
          [1, 'about:blank', 'you', undefined],
          [2, 'http://localhost:3000/', 'agent', 'testBrowser'],
          [3, 'Cart', 'agent', 'testBrowser'],
        ],
      });
    });

    it('drops a page that closed, and every tab of it when it ends, leaving the floor’s own', async () => {
      // Arrange
      const { browsers, engines } = setup();
      engines.pagesAt.set('ws://run', ['about:blank', 'http://localhost:3000/']);
      await browsers.start('floor-1', YOU);
      await browsers.follow('floor-1', 'test-run:task-1', 'ws://run', ADA, 'testRun');
      const followed = engines.followed[0]!;

      // Act
      followed.events.closed(followed.pages[0]!);
      const afterClose = browsers.list().length;
      followed.events.ended();
      engines.last.events.closed(followed.pages[1]!);

      // Assert
      expect({ afterClose, left: browsers.list().map((tab) => tab.openedBy.kind) }).toEqual({
        afterClose: 2,
        left: ['you'],
      });
    });

    it('lets go of a browser it follows, and of the one before when it follows again under one key', async () => {
      // Arrange
      const { browsers, engines } = setup();
      engines.pagesAt.set('ws://one', ['http://a/']);
      engines.pagesAt.set('ws://two', ['http://b/']);
      await browsers.follow('floor-1', 'key', 'ws://one', ADA, 'testBrowser');

      // Act
      await browsers.follow('floor-1', 'key', 'ws://two', ADA, 'testBrowser');
      engines.followed[0]!.events.ended();
      const shown = browsers.list().map((tab) => tab.url);
      await browsers.release('key');
      await browsers.release('key');

      // Assert
      expect({
        shown,
        left: browsers.list(),
        closed: engines.followed.map((engine) => engine.closed),
      }).toEqual({
        shown: ['http://b/'],
        left: [],
        closed: [true, true],
      });
    });

    it('says when it cannot reach the browser, and shows nothing of it', async () => {
      // Arrange
      const { browsers, engines } = setup();
      engines.failing = 'Nothing listens there.';

      // Act
      const [, failure] = await browsers.follow('floor-1', 'key', 'ws://gone', ADA, 'testRun');
      await browsers.release('key');

      // Assert
      expect({ failure, tabs: browsers.list() }).toEqual({
        failure: new BrowserFailure('Nothing listens there.'),
        tabs: [],
      });
    });

    it('lets go of what it follows when its floor closes or the office stops', async () => {
      // Arrange
      const { browsers, engines } = setup();
      engines.pagesAt.set('ws://one', ['http://a/']);
      await browsers.follow('floor-1', 'one', 'ws://one', ADA, 'testBrowser');
      await browsers.follow('floor-2', 'two', 'ws://one', ADA, 'testBrowser');

      // Act
      await browsers.closeFloor('floor-1');
      const afterClose = browsers.list().map((tab) => tab.floorId);
      await browsers.shutdown();

      // Assert
      expect({ afterClose, closed: engines.followed.map((engine) => engine.closed) }).toEqual({
        afterClose: ['floor-2'],
        closed: [true, true],
      });
    });
  });

  describe('closing', () => {
    it('closes a floor’s browser and forgets its profile, leaving other floors alone', async () => {
      // Arrange
      const { browsers, engines } = setup();
      await browsers.start('floor-1', YOU);
      await browsers.start('floor-2', YOU);

      // Act
      await browsers.closeFloor('floor-1');
      await browsers.closeFloor('floor-3');

      // Assert
      expect({
        closed: engines.launched.map((engine) => engine.closed),
        forgotten: engines.forgotten,
        left: browsers.list().map((tab) => tab.floorId),
      }).toEqual({
        closed: [true, false],
        forgotten: ['/data/floors/floor-1/browser', '/data/floors/floor-3/browser'],
        left: ['floor-2'],
      });
    });

    it('forgets a floor whose browser never started', async () => {
      // Arrange
      const { browsers, engines } = setup();
      engines.failing = 'No Chrome';
      const failed = browsers.start('floor-1', YOU);

      // Act
      await browsers.closeFloor('floor-1');
      await failed;

      // Assert
      expect(engines.forgotten).toEqual(['/data/floors/floor-1/browser']);
    });

    it('starts again after its browser ended', async () => {
      // Arrange
      const { browsers, engines } = setup();
      await browsers.start('floor-1', YOU);
      engines.last.events.ended();
      const left = browsers.list().length;

      // Act
      await browsers.start('floor-1', YOU);

      // Assert
      expect([left, engines.launched.length, browsers.list()[0]?.number]).toEqual([0, 2, 1]);
    });

    it('closes every browser on shutdown', async () => {
      // Arrange
      const { browsers, engines } = setup();
      await browsers.start('floor-1', YOU);
      const ended = vi.fn();
      await browsers.watch('web-1', 1, 1, 1, { ...noWatcher, ended });
      engines.failing = 'No Chrome';
      void browsers.start('floor-2', YOU);

      // Act
      await browsers.shutdown();

      // Assert
      expect([
        engines.launched.map((engine) => engine.closed),
        browsers.list(),
        ended.mock.calls.length,
      ]).toEqual([[true], [], 1]);
    });
  });
});
