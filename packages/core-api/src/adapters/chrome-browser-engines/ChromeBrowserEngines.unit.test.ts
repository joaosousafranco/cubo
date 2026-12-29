import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { FakeCdpSocket } from '../../../test/FakeCdpSocket';
import { listeningOffice } from '../../../test/ListeningOffice';
import type { BrowserFrame } from '../../domain/models/Browser';
import { BrowserFailure } from '../../domain/models/BrowserFailure';
import { OfficeAddresses } from '../../domain/models/OfficeAddresses';
import { PageHeldByDialogFailure } from '../../domain/models/PageHeldByDialogFailure';
import { PageNotAnsweringFailure } from '../../domain/models/PageNotAnsweringFailure';
import { PageSilentFailure } from '../../domain/models/PageSilentFailure';
import type { BrowserPage, BrowserPageEvents } from '../../domain/ports/BrowserEngines';
import type { MachineAddresses } from '../../domain/ports/MachineAddresses';
import { CALL_LIMIT_MS, type CdpSocket } from '../cdp-connection/CdpConnection';
import { CdpFields } from '../cdp-fields/CdpFields';
import { CdpSockets } from '../cdp-sockets/CdpSockets';
import { ChromeLocations } from '../chrome-locations/ChromeLocations';
import { type ChromeLaunch, ChromeProcess } from '../chrome-process/ChromeProcess';
import { ProfileHolders } from '../chrome-process/ProfileHolders';
import { NodeProcesses } from '../node-processes/NodeProcesses';
import { QuietRemover } from '../quiet-remover/QuietRemover';
import { ChromeBrowserEngines, FOLLOWED_PAGE_MS } from './ChromeBrowserEngines';
import { ARM_LIMIT_MS } from './ChromeFrameHold';

type Collaborators = {
  readonly chromePath?: () => string | undefined;
  readonly launch?: (
    path: string,
    profileDir: string,
  ) => Promise<Result<ChromeLaunch, BrowserFailure>>;
  readonly connect?: (endpoint: string) => Promise<Result<CdpSocket, BrowserFailure>>;
  readonly remove?: (path: string) => Promise<void>;
  readonly office?: OfficeAddresses;
};

/** The engines over the collaborators a test fakes, and this computer's own for the rest. */
function enginesWith({
  chromePath,
  launch,
  connect,
  remove,
  office = listeningOffice(),
}: Collaborators = {}): ChromeBrowserEngines {
  const locations = chromePath
    ? mock<ChromeLocations>({ find: chromePath })
    : new ChromeLocations();
  const chrome = launch
    ? mock<ChromeProcess>({ launch })
    : new ChromeProcess(new ProfileHolders(new NodeProcesses()));
  const sockets = connect ? mock<CdpSockets>({ open: connect }) : new CdpSockets();
  const remover = remove ? mock<QuietRemover>({ remove }) : new QuietRemover();
  return new ChromeBrowserEngines(locations, chrome, sockets, remover, new CdpFields(), office, {
    atStart: 'AT_START',
  });
}

type Scripted = Record<string, unknown> | { error: string };
type Replies = Record<string, Scripted | ((params: Record<string, unknown>) => Scripted)>;

function fakeChrome(replies: Replies = {}) {
  let targets = 0;
  let sessions = 0;
  const socket = new FakeCdpSocket((call) => {
    const scripted = replies[call.method];
    if (scripted) return typeof scripted === 'function' ? scripted(call.params) : scripted;
    if (call.method === 'Target.getTargets') {
      return {
        targetInfos: [
          { targetId: 'initial', type: 'page' },
          { targetId: 'worker', type: 'service_worker' },
        ],
      };
    }
    if (call.method === 'Target.createTarget') return { targetId: `target-${++targets}` };
    if (call.method === 'Target.attachToTarget') return { sessionId: `session-${++sessions}` };
    return {};
  });
  return socket;
}

type Heard = { changed: string[]; opened: string[]; closed: string[]; ended: number };

function listener(): BrowserPageEvents & { heard: Heard } {
  const heard: Heard = { changed: [], opened: [], closed: [], ended: 0 };
  return {
    heard,
    changed: (page, info) => heard.changed.push(`${page.id} ${info.title} ${info.url}`),
    opened: (page, opener, info) =>
      heard.opened.push(`${page.id} from ${opener?.id ?? '?'} ${info.url}`),
    closed: (page) => heard.closed.push(page.id),
    ended: () => {
      heard.ended += 1;
    },
  };
}

async function started(
  socket = fakeChrome(),
  exited: Promise<void> = Promise.resolve(),
  office?: OfficeAddresses,
) {
  const stops: string[] = [];
  const engines = enginesWith({
    ...(office ? { office } : {}),
    chromePath: () => '/usr/bin/google-chrome',
    launch: async (path) =>
      Ok({
        endpoint: `ws://127.0.0.1:9222/${path}`,
        exited,
        stop: () => void stops.push('stop'),
      }),
    connect: async () => Ok(socket),
  });
  const events = listener();
  const [engine, failure] = await engines.launch('/profiles/floor-1', events);
  if (!engine) throw new Error(String(failure));
  return { engine, socket, events, stops };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function aPage(socket = fakeChrome()) {
  const setup = await started(socket);
  const [page] = await setup.engine.newPage('https://example.com');
  if (!page) throw new Error('no page');
  return { ...setup, page };
}

const onSession = (socket: FakeCdpSocket, method: string) =>
  socket.sent
    .filter((call) => call.method === method)
    .map((call) => ({ params: call.params, sessionId: call.sessionId }));

describe('ChromeBrowserEngines', () => {
  it('follows the browser’s pages and closes the blank page Chrome starts with', async () => {
    // Act
    const { socket } = await started();

    // Assert
    expect(socket.sent.map((call) => [call.method, call.params])).toEqual([
      ['Target.setDiscoverTargets', { discover: true }],
      ['Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }],
      ['Target.getTargets', {}],
      ['Target.closeTarget', { targetId: 'initial' }],
    ]);
  });

  it('opens a page on a session of its own', async () => {
    // Act
    const { socket, page } = await aPage();

    // Assert
    expect([page.id, socket.methods().slice(4), onSession(socket, 'Page.enable')]).toEqual([
      'target-1',
      ['Target.createTarget', 'Target.attachToTarget', 'Page.enable'],
      [{ params: {}, sessionId: 'session-1' }],
    ]);
  });

  it('keeps the focus in a page once asked to, turning it on one time only', async () => {
    // Arrange
    const { socket, page } = await aPage();

    // Act
    const results = [await page.holdFocus(), await page.holdFocus()];

    // Assert
    expect([results, onSession(socket, 'Emulation.setFocusEmulationEnabled')]).toEqual([
      [Ok(undefined), Ok(undefined)],
      [{ params: { enabled: true }, sessionId: 'session-1' }],
    ]);
  });

  it('says why a page could not be given the focus, and tries again when asked', async () => {
    // Arrange
    const { socket, page } = await aPage(
      fakeChrome({ 'Emulation.setFocusEmulationEnabled': { error: 'No room' } }),
    );

    // Act
    const results = [await page.holdFocus(), await page.holdFocus()];

    // Assert
    expect(results).toEqual(Array(2).fill(Fail(new BrowserFailure('No room'))));
    expect(onSession(socket, 'Emulation.setFocusEmulationEnabled')).toHaveLength(2);
  });

  const dialog = (socket: FakeCdpSocket, type: string, message: string) =>
    socket.emit('Page.javascriptDialogOpening', { type, message }, 'session-1');

  it('dismisses each dialog a page opens, and tells of the latest of them once', async () => {
    // Arrange
    const { socket, page } = await aPage();

    // Act
    for (const type of ['alert', 'confirm', 'prompt', 'beforeunload', 'other', 'confirm'])
      dialog(socket, type, `says ${type}`);
    socket.emit('Page.javascriptDialogClosed', {}, 'session-1');
    dialog(socket, 'alert', 'elsewhere');
    socket.emit('Page.javascriptDialogOpening', { type: 'alert' }, 'session-9');
    socket.emit('Page.javascriptDialogClosed', {}, 'session-9');
    const told = page.takeDialogs();

    // Assert
    expect(told.map(({ kind, message, dismissed }) => `${kind} ${message} ${dismissed}`)).toEqual([
      'prompt says prompt true',
      'beforeunload says beforeunload true',
      'alert says other true',
      'confirm says confirm true',
      'alert elsewhere true',
    ]);
    expect(page.takeDialogs()).toEqual([]);
    expect(onSession(socket, 'Page.handleJavaScriptDialog')[0]).toEqual({
      params: { accept: false },
      sessionId: 'session-1',
    });
  });

  it.each(['Target.createTarget', 'Target.attachToTarget'])(
    'says when %s fails',
    async (method) => {
      // Arrange
      const { engine } = await started(fakeChrome({ [method]: { error: 'No room' } }));

      // Act
      const [, failure] = await engine.newPage('about:blank');

      // Assert
      expect(failure).toEqual(new BrowserFailure('No room'));
    },
  );

  describe('a page', () => {
    it('goes to an address and says when it cannot', async () => {
      // Arrange
      const socket = fakeChrome();
      const { page } = await aPage(socket);

      // Act
      const went = await page.navigate('https://example.com/a');
      const refusing = fakeChrome({ 'Page.navigate': { errorText: 'net::ERR_NAME_NOT_RESOLVED' } });
      const { page: lost } = await aPage(refusing);
      const failed = await lost.navigate('https://nowhere.invalid');
      const { page: broken } = await aPage(fakeChrome({ 'Page.navigate': { error: 'Gone' } }));

      // Assert
      expect([
        went,
        failed,
        await broken.navigate('x'),
        onSession(socket, 'Page.navigate'),
      ]).toEqual([
        [undefined, undefined],
        [undefined, new BrowserFailure('https://nowhere.invalid: net::ERR_NAME_NOT_RESOLVED')],
        [undefined, new BrowserFailure('Gone')],
        [{ params: { url: 'https://example.com/a' }, sessionId: 'session-1' }],
      ]);
    });

    it('goes back and forward through its history, and stays put at either end', async () => {
      // Arrange
      const socket = fakeChrome({
        'Page.getNavigationHistory': { currentIndex: 1, entries: [{ id: 10 }, { id: 11 }] },
      });
      const { page } = await aPage(socket);

      // Act
      await page.back();
      await page.forward();

      // Assert
      expect(onSession(socket, 'Page.navigateToHistoryEntry')).toEqual([
        { params: { entryId: 10 }, sessionId: 'session-1' },
      ]);
    });

    it('says when it cannot read its history', async () => {
      // Arrange
      const { page } = await aPage(
        fakeChrome({ 'Page.getNavigationHistory': { error: 'Detached' } }),
      );

      // Act
      const [, failure] = await page.back();

      // Assert
      expect(failure).toEqual(new BrowserFailure('Detached'));
    });

    it('reloads', async () => {
      // Arrange
      const socket = fakeChrome();
      const { page } = await aPage(socket);

      // Act
      const reloaded = await page.reload();

      // Assert
      expect([reloaded, onSession(socket, 'Page.reload').length]).toEqual([
        [undefined, undefined],
        1,
      ]);
    });

    it('sizes itself to the pane and sends acknowledged pictures while watched', async () => {
      // Arrange
      const socket = fakeChrome();
      const { page } = await aPage(socket);
      const frames: BrowserFrame[] = [];
      await page.watch(800.4, 600, 2, (frame) => frames.push(frame));

      // Act
      socket.emit(
        'Page.screencastFrame',
        { data: 'one', sessionId: 7, metadata: { deviceWidth: 800, deviceHeight: 600 } },
        'session-1',
      );
      socket.emit('Page.screencastFrame', { data: 'elsewhere', sessionId: 8 }, 'session-9');
      socket.emit('Page.screencastFrame', { data: 'bare', sessionId: 10 }, 'session-1');
      await page.unwatch();
      socket.emit('Page.screencastFrame', { data: 'two', sessionId: 9 }, 'session-1');

      // Assert
      expect({
        frames,
        metrics: onSession(socket, 'Emulation.setDeviceMetricsOverride')[0]?.params,
        screencast: onSession(socket, 'Page.startScreencast')[0]?.params,
        acks: onSession(socket, 'Page.screencastFrameAck').map((call) => call.params.sessionId),
        stopped: onSession(socket, 'Page.stopScreencast').length,
      }).toEqual({
        frames: [
          { data: 'one', width: 800, height: 600 },
          { data: 'bare', width: 0, height: 0 },
        ],
        metrics: { width: 800, height: 600, deviceScaleFactor: 2, mobile: false },
        screencast: {
          format: 'jpeg',
          quality: 80,
          maxWidth: 1600,
          maxHeight: 1200,
          everyNthFrame: 1,
        },
        acks: [7, 10, 9],
        stopped: 1,
      });
    });

    it('says when it cannot be sized', async () => {
      // Arrange
      const { page } = await aPage(
        fakeChrome({ 'Emulation.setDeviceMetricsOverride': { error: 'No' } }),
      );

      // Act
      const [, failure] = await page.watch(1, 1, 1, () => undefined);

      // Assert
      expect(failure).toEqual(new BrowserFailure('No'));
    });

    it('passes the mouse, the wheel, keys and text on to the page', async () => {
      // Arrange
      const socket = fakeChrome();
      const { page } = await aPage(socket);

      // Act
      await page.input({
        kind: 'mouse',
        type: 'mousePressed',
        x: 1,
        y: 2,
        button: 'right',
        clickCount: 1,
        modifiers: 0,
      });
      await page.input({
        kind: 'mouse',
        type: 'mouseReleased',
        x: 1,
        y: 2,
        button: 'right',
        clickCount: 1,
        modifiers: 0,
      });
      await page.input({ kind: 'wheel', x: 1, y: 2, deltaX: 0, deltaY: 120, modifiers: 2 });
      await page.input({
        kind: 'key',
        type: 'keyDown',
        key: 'a',
        code: 'KeyA',
        text: 'a',
        keyCode: 65,
        modifiers: 0,
      });
      await page.input({
        kind: 'key',
        type: 'keyDown',
        key: 'Enter',
        code: 'Enter',
        keyCode: 13,
        modifiers: 0,
      });
      await page.input({
        kind: 'key',
        type: 'keyUp',
        key: 'a',
        code: 'KeyA',
        text: 'a',
        keyCode: 65,
        modifiers: 0,
      });
      await page.input({ kind: 'text', text: 'olá' });

      // Assert
      expect(
        socket.sent
          .filter((call) => call.method.startsWith('Input.'))
          .map((call) => [
            call.method,
            call.params.type,
            call.params.buttons,
            call.params.text ?? null,
          ]),
      ).toEqual([
        ['Input.dispatchMouseEvent', 'mousePressed', 2, null],
        ['Input.dispatchMouseEvent', 'mouseReleased', 0, null],
        ['Input.dispatchMouseEvent', 'mouseWheel', undefined, null],
        ['Input.dispatchKeyEvent', 'keyDown', undefined, 'a'],
        ['Input.dispatchKeyEvent', 'rawKeyDown', undefined, null],
        ['Input.dispatchKeyEvent', 'keyUp', undefined, null],
        ['Input.insertText', undefined, undefined, 'olá'],
      ]);
    });

    it('says when input is refused', async () => {
      // Arrange
      const { page } = await aPage(fakeChrome({ 'Input.insertText': { error: 'Detached' } }));

      // Act
      const [, failure] = await page.input({ kind: 'text', text: 'x' });

      // Assert
      expect(failure).toEqual(new BrowserFailure('Detached'));
    });

    it.each([
      [{ result: { value: { title: 'Orders' } } }, [{ title: 'Orders' }, undefined]],
      [{ result: {} }, [undefined, undefined]],
      [
        {
          result: {},
          exceptionDetails: { text: 'Uncaught', exception: { description: 'ReferenceError: x' } },
        },
        [undefined, new BrowserFailure('ReferenceError: x')],
      ],
      [{ exceptionDetails: { text: 'Uncaught' } }, [undefined, new BrowserFailure('Uncaught')]],
      [
        { exceptionDetails: { lineNumber: 1 } },
        [undefined, new BrowserFailure('The script failed.')],
      ],
      [{ error: 'Detached' }, [undefined, new BrowserFailure('Detached')]],
    ])('runs a script and gives back %j', async (reply, result) => {
      // Arrange
      const { page } = await aPage(fakeChrome({ 'Runtime.evaluate': reply }));

      // Act
      const value = await page.evaluate('document.title');

      // Assert
      expect(value).toEqual(result);
    });

    /** A browser that makes the office's world, numbered 7, and says so as Chrome does, before it answers. */
    const withWorld = (
      replies: Replies = {},
      context: Record<string, unknown> = {},
      also: (socket: FakeCdpSocket) => void = () => undefined,
    ) => {
      const made = { id: 7, uniqueId: 'office.1', name: 'cubo', ...context };
      const socket: FakeCdpSocket = fakeChrome({
        'Runtime.evaluate': { result: { value: 'read' } },
        ...replies,
      });
      const send = socket.send.bind(socket);
      socket.send = (text) => {
        const call = JSON.parse(text);
        if (call.method === 'Page.createIsolatedWorld') {
          socket.emit(
            'Runtime.executionContextCreated',
            { context: { auxData: { type: 'isolated', frameId: 'target-1' }, ...made } },
            call.sessionId,
          );
          also(socket);
        }
        send(text);
      };
      return socket;
    };

    it('runs the office’s own script in a world of its own, by the id no other world is ever given', async () => {
      // Arrange
      const socket = withWorld({ 'Page.createIsolatedWorld': { executionContextId: 7 } });
      const { page } = await aPage(socket);

      // Act
      const value = await page.inspect('document.title');

      // Assert
      expect([value, onSession(socket, 'Page.createIsolatedWorld')]).toEqual([
        ['read', undefined],
        [{ params: { frameId: 'target-1', worldName: 'cubo' }, sessionId: 'session-1' }],
      ]);
      expect(onSession(socket, 'Runtime.evaluate')).toEqual([
        {
          params: {
            expression: 'document.title',
            returnByValue: true,
            awaitPromise: true,
            uniqueContextId: 'office.1',
          },
          sessionId: 'session-1',
        },
      ]);
    });

    it.each<[string, Record<string, unknown>]>([
      ['the page’s own', { name: '', auxData: { type: 'default', frameId: 'target-1' } }],
      ['another frame’s', { auxData: { type: 'isolated', frameId: 'child' } }],
      ['of another name', { name: 'other' }],
      ['not isolated', { auxData: { type: 'default', frameId: 'target-1' } }],
    ])('runs nothing in a world that is %s', async (_case, context) => {
      // Arrange
      const socket = withWorld({ 'Page.createIsolatedWorld': { executionContextId: 7 } }, context);
      const { page } = await aPage(socket);

      // Act
      const value = await page.inspect('document.title');

      // Assert
      expect([value, onSession(socket, 'Runtime.evaluate')]).toEqual([
        [undefined, new BrowserFailure('The page changed while it was read.')],
        [],
      ]);
    });

    const LOOK = [
      'Runtime.discardConsoleEntries',
      'Runtime.enable',
      'Page.createIsolatedWorld',
      'Runtime.disable',
    ];

    it('hears of worlds only while it looks for its own, with none of the page’s logs', async () => {
      // Arrange
      const socket = withWorld({ 'Page.createIsolatedWorld': { executionContextId: 7 } });
      const { page } = await aPage(socket);
      const before = socket.sent.length;

      // Act
      await page.inspect('document.title');

      // Assert
      expect(socket.methods().slice(before)).toEqual([...LOOK, 'Runtime.evaluate']);
    });

    it('looks for its world once at a time, so one read never stops another hearing of it', async () => {
      // Arrange
      const socket = withWorld({ 'Page.createIsolatedWorld': { executionContextId: 7 } });
      const { page } = await aPage(socket);
      const before = socket.sent.length;

      // Act
      const values = await Promise.all([page.inspect('1'), page.inspect('2')]);

      // Assert
      const looks = socket
        .methods()
        .slice(before)
        .filter((method) => method !== 'Runtime.evaluate');
      expect([values, looks]).toEqual([
        [
          ['read', undefined],
          ['read', undefined],
        ],
        [...LOOK, ...LOOK],
      ]);
    });

    it('gives a page that does not answer its time once, not for each call of a look', async () => {
      // Arrange
      vi.useFakeTimers();
      const socket = new FakeCdpSocket((call) => {
        if (call.method.startsWith('Runtime.')) return undefined;
        if (call.method === 'Target.createTarget') return { targetId: 'target-1' };
        return call.method === 'Target.attachToTarget' ? { sessionId: 'session-1' } : {};
      });
      const { page } = await aPage(socket);
      const looking = page.inspect('1');

      // Act
      await vi.advanceTimersByTimeAsync(CALL_LIMIT_MS);

      // Assert
      expect(await looking).toEqual(Fail(new PageNotAnsweringFailure()));
      vi.useRealTimers();
    });

    it('stops hearing of worlds when it cannot start to', async () => {
      // Arrange
      const socket = withWorld({ 'Runtime.enable': { error: 'Detached' } });
      const { page } = await aPage(socket);

      // Act
      const value = await page.inspect('document.title');

      // Assert
      expect([value, socket.methods().at(-1)]).toEqual([
        [undefined, new BrowserFailure('Detached')],
        'Runtime.disable',
      ]);
    });

    it('forgets its worlds once the page is left', async () => {
      // Arrange
      const socket = withWorld(
        { 'Page.createIsolatedWorld': { executionContextId: 7 } },
        {},
        (chrome) => chrome.emit('Runtime.executionContextsCleared', {}, 'session-1'),
      );
      const { page } = await aPage(socket);

      // Act
      const value = await page.inspect('document.title');

      // Assert
      expect(value).toEqual([undefined, new BrowserFailure('The page changed while it was read.')]);
    });

    it.each<[string, Replies, string]>([
      ['no world can be made', { 'Page.createIsolatedWorld': { error: 'No frame' } }, 'No frame'],
      ['the script fails in it', { 'Runtime.evaluate': { error: 'Context gone' } }, 'Context gone'],
    ])('says why it could not read the page: %s', async (_case, replies, message) => {
      // Arrange
      const socket = withWorld({
        'Page.createIsolatedWorld': { executionContextId: 7 },
        ...replies,
      });
      const { page } = await aPage(socket);

      // Act
      const value = await page.inspect('document.title');

      // Assert
      expect(value).toEqual([undefined, new BrowserFailure(message)]);
    });

    /** What a fake page holds at a point: what each node is, and the slot that shows each, by the node's number. */
    type Holds = {
      readonly kinds?: Readonly<Record<string, string>>;
      readonly slots?: Readonly<Record<string, number>>;
    };

    /** A browser whose point holds node 7, with node 8 drawn inside it. */
    const lookingAt = ({ kinds = {}, slots = {} }: Holds = {}, replies: Replies = {}) =>
      withWorld({
        'Page.createIsolatedWorld': { executionContextId: 7 },
        'DOM.getNodeForLocation': (params) => ({
          backendNodeId: params.includeUserAgentShadowDOM ? 8 : 7,
          frameId: 'target-1',
        }),
        'DOM.resolveNode': (params) => ({ object: { objectId: `${params.backendNodeId}` } }),
        'Runtime.callFunctionOn': (params) =>
          params.returnByValue
            ? { result: { value: kinds[`${params.objectId}`] ?? 'seen' } }
            : { result: { objectId: `chain-${params.objectId}` } },
        'Runtime.getProperties': (params) => ({
          result: [
            { name: '0', value: { objectId: `${params.objectId}`.slice('chain-'.length) } },
            { name: 'length', value: { value: 1 } },
          ],
        }),
        'DOM.describeNode': (params) => {
          const slot = slots[`${params.objectId}`];
          return { node: slot ? { assignedSlot: { backendNodeId: slot } } : {} };
        },
        ...replies,
      });

    it.each<[string, Holds, Replies, unknown]>([
      ['a node the office’s world reads whole', {}, {}, Ok('seen')],
      ['a node a closed root keeps', { kinds: { 7: 'closed' } }, {}, Ok('closed')],
      ['a frame', { kinds: { 7: 'frame' } }, {}, Ok('frame')],
      [
        'a node of another frame’s page',
        {},
        { 'DOM.getNodeForLocation': { backendNodeId: 7, frameId: 'inner' } },
        Ok('frame'),
      ],
      ['a node that cannot be looked at', {}, { 'DOM.resolveNode': { error: 'No' } }, Ok('closed')],
      [
        'a node that answers nothing',
        {},
        { 'Runtime.callFunctionOn': { error: 'Gone' } },
        Ok('closed'),
      ],
      [
        'a node shown through a slot a closed root keeps',
        { slots: { 7: 9 }, kinds: { 9: 'closed' } },
        {},
        Ok('closed'),
      ],
      ['a node shown through an open root’s slot', { slots: { 7: 9 } }, {}, Ok('seen')],
      [
        'a node with a closed root of its own',
        {},
        { 'DOM.describeNode': { node: { shadowRoots: [{ shadowRootType: 'closed' }] } } },
        Ok('closed'),
      ],
      [
        'a node with an open root or one of Chrome’s own',
        {},
        {
          'DOM.describeNode': {
            node: { shadowRoots: [{ shadowRootType: 'open' }, { shadowRootType: 'user-agent' }] },
          },
        },
        Ok('seen'),
      ],
      [
        'a node shown through an open slot that a closed one shows',
        { slots: { 7: 9, 9: 11 }, kinds: { 11: 'closed' } },
        {},
        Ok('closed'),
      ],
      [
        'a node with nothing to look through',
        {},
        { 'Runtime.getProperties': { error: 'Gone' } },
        Ok('closed'),
      ],
      [
        'a node whose holders cannot be asked for',
        {},
        {
          'Runtime.callFunctionOn': (params) =>
            params.returnByValue ? { result: { value: 'seen' } } : { error: 'Gone' },
          // As Chrome answers when asked for the properties of no object.
          'Runtime.getProperties': { error: 'No object' },
        },
        Ok('closed'),
      ],
      [
        'a drawing whose inside cannot be found',
        { kinds: { 7: 'use', 0: '' } },
        {
          'DOM.getNodeForLocation': (params) =>
            params.includeUserAgentShadowDOM
              ? { error: 'Gone' }
              : { backendNodeId: 7, frameId: 'target-1' },
          'DOM.resolveNode': (params) =>
            params.backendNodeId ? { object: { objectId: '7' } } : { error: 'No node' },
        },
        Ok('closed'),
      ],
      [
        'a node that cannot be described',
        {},
        { 'DOM.describeNode': { error: 'Gone' } },
        Ok('closed'),
      ],
      ['a drawing that draws a link', { kinds: { 7: 'use', 8: 'link' } }, {}, Ok('closed')],
      ['a drawing that draws none', { kinds: { 7: 'use', 8: 'none' } }, {}, Ok('seen')],
      ['a drawing that cannot be looked into', { kinds: { 7: 'use', 8: '' } }, {}, Ok('closed')],
      [
        'no node',
        {},
        { 'DOM.getNodeForLocation': { error: 'No node found at given location' } },
        Ok('nothing'),
      ],
      [
        'a page that cannot be asked',
        {},
        { 'DOM.getNodeForLocation': { error: 'Target closed' } },
        Fail(new BrowserFailure('Target closed')),
      ],
    ])('says, of the point in the page, %s', async (_case, holds, replies, expected) => {
      // Arrange
      const { page } = await aPage(lookingAt(holds, replies));

      // Act
      const beneath = await page.beneath(200, 20);

      // Assert
      expect(beneath).toEqual(expected);
    });

    it('says why it could not look: no world can be made to look from', async () => {
      // Arrange
      const { page } = await aPage(
        lookingAt({}, { 'Page.createIsolatedWorld': { error: 'No world' } }),
      );

      // Act
      const beneath = await page.beneath(200, 20);

      // Assert
      expect(beneath).toEqual(Fail(new BrowserFailure('No world')));
    });

    it('asks for the node at the point, in whole pixels, and lets go of all it took', async () => {
      // Arrange
      const socket = lookingAt();
      const { page } = await aPage(socket);

      // Act
      await page.beneath(50.4, 119.6);

      // Assert
      expect([
        onSession(socket, 'DOM.getNodeForLocation')[0]?.params,
        onSession(socket, 'DOM.resolveNode')[0]?.params,
        onSession(socket, 'Runtime.releaseObjectGroup')[0]?.params,
      ]).toEqual([
        { x: 50, y: 120, includeUserAgentShadowDOM: false, ignorePointerEventsNone: false },
        { backendNodeId: 7, executionContextId: 7, objectGroup: 'cubo-beneath-1' },
        { objectGroup: 'cubo-beneath-1' },
      ]);
    });

    it.each([
      [{ data: 'cG5n' }, ['cG5n', undefined]],
      [{}, ['', undefined]],
      [{ error: 'Hidden' }, [undefined, new BrowserFailure('Hidden')]],
    ])('takes a screenshot from %j', async (reply, result) => {
      // Arrange
      const { page } = await aPage(fakeChrome({ 'Page.captureScreenshot': reply }));

      // Act
      const shot = await page.screenshot();

      // Assert
      expect(shot).toEqual(result);
    });
  });

  describe('events', () => {
    it('says when a page’s title or address changes, and ignores pages it does not know', async () => {
      // Arrange
      const { socket, events } = await aPage();

      // Act
      socket.emit('Target.targetInfoChanged', {
        targetInfo: { targetId: 'target-1', title: 'Orders', url: 'http://a' },
      });
      socket.emit('Target.targetInfoChanged', {
        targetInfo: { targetId: 'other', title: 'x', url: 'y' },
      });
      socket.emit('Target.targetInfoChanged', {});

      // Assert
      expect(events.heard.changed).toEqual(['target-1 Orders http://a']);
    });

    it('turns pop-ups into pages, knowing who opened them', async () => {
      // Arrange
      const { socket, events } = await aPage();

      // Act
      socket.emit('Target.targetCreated', {
        targetInfo: {
          targetId: 'popup-1',
          type: 'page',
          openerId: 'target-1',
          url: 'https://login',
          title: '',
        },
      });
      socket.emit('Target.targetCreated', {
        targetInfo: { targetId: 'own', type: 'page', url: 'about:blank' },
      });
      socket.emit('Target.targetCreated', {
        targetInfo: { targetId: 'w', type: 'worker', openerId: 'target-1' },
      });
      socket.emit('Target.targetCreated', {
        targetInfo: { targetId: 'popup-2', type: 'page', openerId: 'gone', url: 'https://x' },
      });
      await flush();

      // Assert
      expect(events.heard.opened).toEqual([
        'popup-1 from target-1 https://login',
        'popup-2 from ? https://x',
      ]);
    });

    it('drops a pop-up it could not reach', async () => {
      // Arrange
      const { socket, events } = await aPage(fakeChrome());
      const refusing = fakeChrome({ 'Target.attachToTarget': { error: 'Gone' } });
      const other = await started(refusing);

      // Act
      refusing.emit('Target.targetCreated', {
        targetInfo: { targetId: 'p', type: 'page', openerId: 'x', url: 'u' },
      });
      await flush();

      // Assert
      expect([other.events.heard.opened, events.heard.opened, socket.closed]).toEqual([
        [],
        [],
        false,
      ]);
    });

    it('says when a page closes itself, but not when the office closed it', async () => {
      // Arrange
      const socket = fakeChrome();
      const { engine, events, page } = await aPage(socket);
      const [second] = await engine.newPage('about:blank');

      // Act
      await second?.close();
      socket.emit('Target.targetDestroyed', { targetId: 'target-2' });
      socket.emit('Target.targetDestroyed', { targetId: page.id });
      socket.emit('Target.targetDestroyed', { targetId: page.id });

      // Assert
      expect([
        events.heard.closed,
        onSession(socket, 'Target.closeTarget').map((call) => call.params),
      ]).toEqual([['target-1'], [{ targetId: 'initial' }, { targetId: 'target-2' }]]);
    });

    it('says when the browser ends on its own, and not when the office closed it', async () => {
      // Arrange
      const crashing = await started();
      const closing = await started();

      // Act
      crashing.socket.drop();
      await closing.engine.close();
      closing.socket.drop();

      // Assert
      expect({
        crashed: [crashing.events.heard.ended, crashing.stops.length],
        closed: [
          closing.events.heard.ended,
          closing.stops.length,
          closing.socket.closed,
          closing.socket.methods().at(-1),
        ],
      }).toEqual({ crashed: [1, 1], closed: [0, 2, true, 'Browser.close'] });
    });

    it('waits for the Chrome it started to end before it says it closed', async () => {
      // Arrange
      let end = () => {};
      const { engine } = await started(
        fakeChrome(),
        new Promise<void>((resolve) => {
          end = resolve;
        }),
      );
      const steps: string[] = [];

      // Act
      const closing = engine.close().then(() => steps.push('closed'));
      await flush();
      steps.push('chrome ended');
      end();
      await closing;

      // Assert
      expect(steps).toEqual(['chrome ended', 'closed']);
    });
  });

  describe('keeping off the office’s own address', () => {
    const PATTERNS = [{ urlPattern: '*://*:4517/*' }, { urlPattern: '*://*:9222/*' }];
    const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };

    /** What was sent on one target's session, in order. */
    const STARTED = [
      ['Page.enable', {}],
      ['Page.addScriptToEvaluateOnNewDocument', { source: 'AT_START', worldName: 'cubo' }],
    ];
    const sentOn = (socket: FakeCdpSocket, sessionId: string) =>
      socket.sent
        .filter((call) => call.sessionId === sessionId)
        .map((call) => [call.method, call.params]);

    it('holds a new page at its start, guards it, and only then lets it go on', async () => {
      // Arrange
      const { socket } = await started();

      // Act
      socket.emit('Target.attachedToTarget', {
        sessionId: 'guard-1',
        waitingForDebugger: true,
        targetInfo: { targetId: 'target-1', type: 'page' },
      });
      await flush();

      // Assert
      expect(sentOn(socket, 'guard-1')).toEqual([
        ...STARTED,
        ['Fetch.enable', { patterns: PATTERNS }],
        ['Target.setAutoAttach', AUTO_ATTACH],
        ['Runtime.runIfWaitingForDebugger', {}],
      ]);
    });

    it('guards the frames and workers under a page the same way, and leaves alone what is not held', async () => {
      // Arrange
      const { socket } = await started();

      // Act
      socket.emit(
        'Target.attachedToTarget',
        {
          sessionId: 'frame-1',
          waitingForDebugger: false,
          targetInfo: { targetId: 'frame', type: 'iframe' },
        },
        'guard-1',
      );
      await flush();

      // Assert
      expect(sentOn(socket, 'frame-1')).toEqual([
        ...STARTED,
        ['Fetch.enable', { patterns: PATTERNS }],
        ['Target.setAutoAttach', AUTO_ATTACH],
      ]);
    });

    it('fails a request to the office, a redirect hop to it, and lets every other request go on', async () => {
      // Arrange
      const { socket } = await started();
      const paused = (requestId: string, url: string) =>
        socket.emit('Fetch.requestPaused', { requestId, request: { url } }, 'guard-1');

      // Act
      paused('r-1', 'http://127.0.0.1:4517/api/snapshot');
      paused('r-2', 'http://localhost:5173/app.js');
      paused('r-3', 'https://example.com/');
      paused('r-4', 'http://192.168.1.20:4517/');
      paused('r-5', 'http://[::1]:4517/redirected');
      await flush();

      // Assert
      expect(sentOn(socket, 'guard-1')).toEqual([
        ['Fetch.failRequest', { requestId: 'r-1', errorReason: 'BlockedByClient' }],
        ['Fetch.continueRequest', { requestId: 'r-2' }],
        ['Fetch.continueRequest', { requestId: 'r-3' }],
        ['Fetch.failRequest', { requestId: 'r-4', errorReason: 'BlockedByClient' }],
        ['Fetch.failRequest', { requestId: 'r-5', errorReason: 'BlockedByClient' }],
      ]);
    });

    it('pauses every request when the office listens on a default web port, and the dev port as well', async () => {
      // Arrange
      const web = listeningOffice();
      web.listening([443, 4518], ['127.0.0.1']);
      const { socket } = await started(fakeChrome(), Promise.resolve(), web);

      // Act
      socket.emit('Target.attachedToTarget', {
        sessionId: 'guard-1',
        targetInfo: { targetId: 'target-1', type: 'page' },
      });
      await flush();

      // Assert
      expect(sentOn(socket, 'guard-1')[STARTED.length]).toEqual([
        'Fetch.enable',
        {
          patterns: [
            { urlPattern: '*' },
            { urlPattern: '*://*:4518/*' },
            { urlPattern: '*://*:9222/*' },
          ],
        },
      ]);
    });

    it('does not start a browser before the office listens: it could not be guarded', async () => {
      // Arrange
      const idle = new OfficeAddresses(mock<MachineAddresses>({ addresses: () => [] }));
      const launched: string[] = [];
      const engines = enginesWith({
        chromePath: () => 'chrome',
        launch: async (path) => {
          launched.push(path);
          return Ok({
            endpoint: 'ws://127.0.0.1:9222/x',
            exited: Promise.resolve(),
            stop: () => undefined,
          });
        },
        office: idle,
      });

      // Act
      const [engine, failure] = await engines.launch('/p', listener());

      // Assert
      expect([engine, failure, launched]).toEqual([
        undefined,
        new BrowserFailure('The browser cannot start before the office listens.'),
        [],
      ]);
    });

    it.each(['Fetch.enable', 'Target.setAutoAttach'])(
      'never lets a target go on when %s fails for it, and closes it',
      async (method) => {
        // Arrange
        const failing = new FakeCdpSocket((call) =>
          call.method === method && call.sessionId === 'guard-1' ? { error: 'No' } : {},
        );
        const { socket: guarded } = await started(failing);

        // Act
        guarded.emit('Target.attachedToTarget', {
          sessionId: 'guard-1',
          waitingForDebugger: true,
          targetInfo: { targetId: 'target-1', type: 'page' },
        });
        await flush();

        // Assert
        expect({
          resumed: sentOn(guarded, 'guard-1').some(
            ([sent]) => sent === 'Runtime.runIfWaitingForDebugger',
          ),
          closed: guarded.sent.filter((call) => call.method === 'Target.closeTarget').at(-1)
            ?.params,
        }).toEqual({ resumed: false, closed: { targetId: 'target-1' } });
      },
    );

    it('lets a worker go on although Chrome has no Fetch for it: its requests come through its page', async () => {
      // Arrange
      const failing = new FakeCdpSocket((call) =>
        call.method === 'Fetch.enable' ? { error: "'Fetch.enable' wasn't found" } : {},
      );
      const { socket } = await started(failing);

      // Act
      socket.emit('Target.attachedToTarget', {
        sessionId: 'worker-1',
        waitingForDebugger: true,
        targetInfo: { targetId: 'worker', type: 'worker' },
      });
      await flush();

      // Assert
      expect(sentOn(socket, 'worker-1').map(([method]) => method)).toEqual([
        'Fetch.enable',
        'Target.setAutoAttach',
        'Runtime.runIfWaitingForDebugger',
      ]);
    });

    it.each(['shared_worker', 'service_worker'])(
      'guards a %s like a page, and lets it go on only once guarded',
      async (type) => {
        // Arrange
        const { socket } = await started();

        // Act
        socket.emit('Target.attachedToTarget', {
          sessionId: 'worker-1',
          waitingForDebugger: true,
          targetInfo: { targetId: 'worker', type },
        });
        await flush();

        // Assert
        expect(sentOn(socket, 'worker-1')).toEqual([
          ['Fetch.enable', { patterns: PATTERNS }],
          ['Target.setAutoAttach', AUTO_ATTACH],
          ['Runtime.runIfWaitingForDebugger', {}],
        ]);
      },
    );

    it.each(
      ['shared_worker', 'service_worker'].flatMap((type) =>
        ['Fetch.enable', 'Target.setAutoAttach'].map((method) => [type, method] as const),
      ),
    )('keeps a %s held when %s fails for it, so it never runs', async (type, method) => {
      // Arrange
      const failing = new FakeCdpSocket((call) =>
        call.method === method && call.sessionId === 'worker-1' ? { error: 'No' } : {},
      );
      const { socket } = await started(failing);

      // Act
      socket.emit('Target.attachedToTarget', {
        sessionId: 'worker-1',
        waitingForDebugger: true,
        targetInfo: { targetId: 'worker', type },
      });
      await flush();

      // Assert
      expect({
        resumed: sentOn(socket, 'worker-1').some(
          ([sent]) => sent === 'Runtime.runIfWaitingForDebugger',
        ),
        closed: socket.sent.filter((call) => call.method === 'Target.closeTarget').at(-1)?.params,
      }).toEqual({ resumed: false, closed: { targetId: 'worker' } });
    });

    it('does not start a browser it cannot guard', async () => {
      // Arrange
      const socket = fakeChrome({ 'Target.setAutoAttach': { error: 'Old Chrome' } });
      const engines = enginesWith({
        chromePath: () => 'chrome',
        launch: async () =>
          Ok({
            endpoint: 'ws://127.0.0.1:9222/x',
            exited: Promise.resolve(),
            stop: () => undefined,
          }),
        connect: async () => Ok(socket),
      });

      // Act
      const [engine, failure] = await engines.launch('/p', listener());

      // Assert
      expect([engine, failure, socket.closed]).toEqual([
        undefined,
        new BrowserFailure('Old Chrome'),
        true,
      ]);
    });
  });

  describe('keeping off the browser’s own debugging port', () => {
    const chromeOn = (port: number, office: OfficeAddresses, socket = fakeChrome()) =>
      enginesWith({
        office,
        chromePath: () => 'chrome',
        launch: async () =>
          Ok({
            endpoint: `ws://127.0.0.1:${port}/devtools/browser/abc`,
            exited: Promise.resolve(),
            stop: () => undefined,
          }),
        connect: async () => Ok(socket),
      });
    const attach = (socket: FakeCdpSocket, sessionId: string) =>
      socket.emit('Target.attachedToTarget', {
        sessionId,
        targetInfo: { targetId: `t-${sessionId}`, type: 'page' },
      });

    it('refuses its port once launched, guards pages against it, and still connects to it itself', async () => {
      // Arrange
      const office = listeningOffice();
      const socket = fakeChrome();
      const opened: string[] = [];
      const engines = enginesWith({
        office,
        chromePath: () => 'chrome',
        launch: async () =>
          Ok({
            endpoint: 'ws://127.0.0.1:9222/devtools/browser/abc',
            exited: Promise.resolve(),
            stop: () => undefined,
          }),
        connect: async (endpoint) => {
          opened.push(endpoint);
          return Ok(socket);
        },
      });

      // Act
      await engines.launch('/profiles/floor-1', listener());
      attach(socket, 'guard-1');
      await flush();
      socket.emit(
        'Fetch.requestPaused',
        { requestId: 'r-1', request: { url: 'http://127.0.0.1:9222/json/version' } },
        'guard-1',
      );
      await flush();

      // Assert
      expect({
        connected: opened,
        refused: office.refuses('http://localhost:9222/json/version'),
        sent: socket.sent
          .filter((call) => call.sessionId === 'guard-1')
          .map((call) => [call.method, call.params]),
      }).toEqual({
        connected: ['ws://127.0.0.1:9222/devtools/browser/abc'],
        refused: true,
        sent: [
          ['Page.enable', {}],
          ['Page.addScriptToEvaluateOnNewDocument', { source: 'AT_START', worldName: 'cubo' }],
          [
            'Fetch.enable',
            { patterns: [{ urlPattern: '*://*:4517/*' }, { urlPattern: '*://*:9222/*' }] },
          ],
          [
            'Target.setAutoAttach',
            { autoAttach: true, waitForDebuggerOnStart: true, flatten: true },
          ],
          ['Fetch.failRequest', { requestId: 'r-1', errorReason: 'BlockedByClient' }],
        ],
      });
    });

    it('lets the port go when its browser ends or its DevTools cannot be reached', async () => {
      // Arrange
      const office = listeningOffice();
      const socket = fakeChrome();
      await chromeOn(9222, office, socket).launch('/profiles/floor-1', listener());
      const during = office.refusedPorts();

      // Act
      socket.drop();
      const ended = office.refusedPorts();
      const unreachable = enginesWith({
        office,
        chromePath: () => 'chrome',
        launch: async () =>
          Ok({
            endpoint: 'ws://127.0.0.1:9444/x',
            exited: Promise.resolve(),
            stop: () => undefined,
          }),
        connect: async () => Fail(new BrowserFailure('The browser could not be reached.')),
      });
      await unreachable.launch('/profiles/floor-2', listener());

      // Assert
      expect([during, ended, office.refusedPorts()]).toEqual([[4517, 9222], [4517], [4517]]);
    });

    it('tells the targets already guarded when another browser launches', async () => {
      // Arrange
      const office = listeningOffice();
      const { socket } = await started(fakeChrome(), Promise.resolve(), office);
      attach(socket, 'guard-1');
      attach(socket, 'guard-2');
      await flush();
      socket.emit('Target.detachedFromTarget', { sessionId: 'guard-2' });
      await flush();
      const before = socket.sent.length;

      // Act
      office.browserListening('floor-2', 9555);
      await flush();

      // Assert
      expect(
        socket.sent.slice(before).map((call) => [call.method, call.sessionId, call.params]),
      ).toEqual([
        [
          'Fetch.enable',
          'guard-1',
          {
            patterns: [
              { urlPattern: '*://*:4517/*' },
              { urlPattern: '*://*:9222/*' },
              { urlPattern: '*://*:9555/*' },
            ],
          },
        ],
      ]);
    });

    it('closes a live target it could not tell the new ports', async () => {
      // Arrange
      const office = listeningOffice();
      const replies: Replies = {};
      const { socket } = await started(fakeChrome(replies), Promise.resolve(), office);
      attach(socket, 'guard-1');
      await flush();
      const before = socket.sent.length;
      replies['Fetch.enable'] = { error: 'Gone' };

      // Act
      office.browserListening('floor-2', 9555);
      await flush();

      // Assert
      expect(socket.sent.slice(before).map((call) => [call.method, call.params])).toEqual([
        ['Fetch.enable', expect.anything()],
        ['Target.closeTarget', { targetId: 't-guard-1' }],
      ]);
    });

    it('stops following the ports once its browser has ended, and never guards a followed browser', async () => {
      // Arrange
      const office = listeningOffice();
      const { socket } = await started(fakeChrome(), Promise.resolve(), office);
      const followedSocket = fakeChrome();
      await enginesWith({ office, connect: async () => Ok(followedSocket) }).connect(
        'ws://127.0.0.1:9666/x',
        listener(),
      );
      socket.drop();

      // Act
      office.browserListening('floor-2', 9555);
      await flush();

      // Assert
      expect([
        socket.methods().includes('Fetch.enable'),
        followedSocket.methods().includes('Fetch.enable'),
      ]).toEqual([false, false]);
    });
  });

  describe('following a browser that runs already', () => {
    const PAGES = {
      'Target.getTargets': {
        targetInfos: [
          { targetId: 'app', type: 'page', title: 'Shop', url: 'http://localhost:3000/' },
          { targetId: 'worker', type: 'service_worker' },
        ],
      },
    };

    async function following(socket = fakeChrome(PAGES)) {
      const engines = enginesWith({ connect: async () => Ok(socket) });
      const events = listener();
      const [engine, failure] = await engines.connect('ws://test', events);
      return { engine, failure, events, socket };
    }

    it('attaches once to a page named again before its attach is answered', async () => {
      // Arrange: the browser tells of the page as new while the page it listed is being attached to.
      const socket = new FakeCdpSocket((call) => {
        if (call.method === 'Target.attachToTarget') return undefined;
        return call.method === 'Target.getTargets' ? PAGES['Target.getTargets'] : {};
      });
      const attaches = () => socket.sent.filter((call) => call.method === 'Target.attachToTarget');
      const connecting = following(socket);
      await flush();
      socket.emit('Target.targetCreated', {
        targetInfo: { targetId: 'app', type: 'page', url: 'http://localhost:3000/' },
      });
      await flush();

      // Act
      for (const { id } of attaches())
        socket.raw(JSON.stringify({ id, result: { sessionId: `session-${id}` } }));
      const { events } = await connecting;
      await flush();

      // Assert
      expect([attaches().length, events.heard.opened]).toEqual([
        1,
        ['app from ? http://localhost:3000/'],
      ]);
    });

    it('attaches to a page again when its first attach failed', async () => {
      // Arrange
      let refused = false;
      const socket = fakeChrome({
        ...PAGES,
        'Target.attachToTarget': () => {
          if (refused) return { sessionId: 'session-1' };
          refused = true;
          return { error: 'No' };
        },
      });
      const { events } = await following(socket);

      // Act
      socket.emit('Target.targetCreated', {
        targetInfo: { targetId: 'app', type: 'page', url: 'http://localhost:3000/' },
      });
      await flush();

      // Assert
      expect(events.heard.opened).toEqual(['app from ? http://localhost:3000/']);
    });

    it('shows the pages it has and every page it opens, once each', async () => {
      // Arrange
      const { socket, events } = await following();

      // Act
      socket.emit('Target.targetCreated', {
        targetInfo: { targetId: 'cart', type: 'page', url: 'http://x/cart' },
      });
      socket.emit('Target.targetCreated', {
        targetInfo: { targetId: 'app', type: 'page', url: 'http://x/' },
      });
      socket.emit('Target.targetCreated', { targetInfo: { targetId: 'w', type: 'worker' } });
      await flush();

      // Assert
      expect({
        opened: events.heard.opened,
        closedPages: socket.sent.filter((call) => call.method === 'Target.closeTarget'),
      }).toEqual({
        opened: ['app from ? http://localhost:3000/', 'cart from ? http://x/cart'],
        closedPages: [],
      });
    });

    it('leaves where the focus is in the pages of a browser it only follows', async () => {
      // Arrange
      const { engine, socket } = await following();
      const [page] = await engine!.newPage('http://x/');

      // Act
      const held = await page?.holdFocus();

      // Assert
      expect([held, socket.methods()]).toEqual([
        Ok(undefined),
        expect.not.arrayContaining(['Emulation.setFocusEmulationEnabled']),
      ]);
    });

    it('answers no dialog in a browser it only follows, and fails what waits behind one', async () => {
      // Arrange: the page's script is never answered, as when a dialog holds it.
      const socket = new FakeCdpSocket((call) => {
        if (call.method === 'Runtime.evaluate') return undefined;
        if (call.method === 'Target.createTarget') return { targetId: 'mine' };
        return call.method === 'Target.attachToTarget' ? { sessionId: 'session-1' } : {};
      });
      const { engine } = await following(socket);
      const [page] = await engine!.newPage('http://x/');
      const waiting = page!.evaluate('confirm("Delete?")');

      // Act
      socket.emit(
        'Page.javascriptDialogOpening',
        { type: 'confirm', message: 'Delete?' },
        'session-1',
      );
      const results = [await waiting, await page!.reload(), await page!.inspect('1')];
      const open = [page!.takeDialogs(), page!.takeDialogs()];
      socket.emit('Page.javascriptDialogClosed', {}, 'session-1');
      const after = [page!.takeDialogs(), await page!.reload()];

      // Assert
      const held = Fail(new PageHeldByDialogFailure());
      const sent = Fail(new PageHeldByDialogFailure('call'));
      const shown = [{ kind: 'confirm', message: 'Delete?', dismissed: false }];
      expect([results, open, after]).toEqual([
        [sent, held, held],
        [shown, shown],
        [[], Ok(undefined)],
      ]);
      expect(socket.methods()).not.toContain('Page.handleJavaScriptDialog');
      expect(socket.methods().filter((method) => method === 'Runtime.disable')).toHaveLength(1);
    });

    /** A followed page whose calls of one method are never answered, until the test answers them. */
    async function silent(method: string) {
      const socket = new FakeCdpSocket((call) => {
        if (call.method === method) return undefined;
        if (call.method === 'Target.createTarget') return { targetId: 'mine' };
        return call.method === 'Target.attachToTarget' ? { sessionId: 'session-1' } : {};
      });
      const { engine } = await following(socket);
      return { engine: engine!, socket };
    }

    it('says an input was sent when a dialog opens before it is answered', async () => {
      // Arrange
      const { engine, socket } = await silent('Input.dispatchMouseEvent');
      const [page] = await engine.newPage('http://x/');
      const clicking = page!.input({
        kind: 'mouse',
        type: 'mouseReleased',
        x: 1,
        y: 1,
        button: 'left',
        clickCount: 1,
        modifiers: 0,
      });

      // Act
      socket.emit('Page.javascriptDialogOpening', { type: 'confirm' }, 'session-1');

      // Assert
      expect(await clicking).toEqual(Fail(new PageHeldByDialogFailure('input')));
    });

    it('takes a page that does not answer as it is followed for one a dialog may hold, until it answers', async () => {
      // Arrange
      vi.useFakeTimers();
      const { engine, socket } = await silent('Page.enable');
      const opening = engine.newPage('http://x/');

      // Act
      await vi.advanceTimersByTimeAsync(FOLLOWED_PAGE_MS - 1);
      let opened = false;
      void opening.then(() => {
        opened = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      const early = opened;
      await vi.advanceTimersByTimeAsync(1);
      const [page] = await opening;
      const held = await page!.reload();
      const enable = socket.sent.find((call) => call.method === 'Page.enable');
      socket.raw(JSON.stringify({ id: enable!.id, result: {} }));
      await vi.advanceTimersByTimeAsync(0);
      const after = await page!.reload();

      // Assert
      expect([early, held, after]).toEqual([false, Fail(new PageSilentFailure()), Ok(undefined)]);
      vi.useRealTimers();
    });

    it('leaves a browser it only follows unguarded: it is not the office’s to hold back', async () => {
      // Arrange
      const { socket } = await following();

      // Act
      socket.emit('Target.attachedToTarget', {
        sessionId: 'theirs-1',
        waitingForDebugger: true,
        targetInfo: { targetId: 'app', type: 'page' },
      });
      socket.emit('Fetch.requestPaused', {
        requestId: 'r',
        request: { url: 'http://127.0.0.1:4517/' },
      });
      await flush();

      // Assert
      expect(
        socket.methods().filter((method) => /^Fetch\.|runIfWaiting|AutoAttach/.test(method)),
      ).toEqual([]);
    });

    it('only lets go of it when closed, leaving the browser running, and says nothing of its end', async () => {
      // Arrange
      const { engine, socket, events } = await following();

      // Act
      await engine?.close();

      // Assert
      expect({
        methods: socket.methods().includes('Browser.close'),
        closed: socket.closed,
        ended: events.heard.ended,
      }).toEqual({ methods: false, closed: true, ended: 0 });
    });

    it('drops a page it cannot reach', async () => {
      // Act
      const { events } = await following(
        fakeChrome({ ...PAGES, 'Target.attachToTarget': { error: 'Gone' } }),
      );

      // Assert
      expect(events.heard.opened).toEqual([]);
    });

    it('says when it cannot reach the browser or follow its pages', async () => {
      // Arrange
      const refusing = fakeChrome({ 'Target.setDiscoverTargets': { error: 'Old Chrome' } });
      const unreachable = enginesWith({
        connect: async () => Fail(new BrowserFailure('The browser could not be reached.')),
      });

      // Act
      const [, gone] = await unreachable.connect('ws://gone', listener());
      const { failure } = await following(refusing);

      // Assert
      expect({ gone, failure, closed: refusing.closed }).toEqual({
        gone: new BrowserFailure('The browser could not be reached.'),
        failure: new BrowserFailure('Old Chrome'),
        closed: true,
      });
    });
  });

  describe('launching', () => {
    it('says Chrome is missing, and how to fix it', async () => {
      // Arrange
      const engines = enginesWith({ chromePath: () => undefined });

      // Act
      const [, failure] = await engines.launch('/p', listener());

      // Assert
      expect(failure).toEqual(
        new BrowserFailure(
          'Chrome is not installed: install Google Chrome or Chromium, or set CUBO_CHROME.',
        ),
      );
    });

    it('passes on a Chrome that would not start', async () => {
      // Arrange
      const engines = enginesWith({
        chromePath: () => 'chrome',
        launch: async () => Fail(new BrowserFailure('Chrome stopped as it started.')),
      });

      // Act
      const [, failure] = await engines.launch('/p', listener());

      // Assert
      expect(failure).toEqual(new BrowserFailure('Chrome stopped as it started.'));
    });

    it('fails and stops Chrome when its debugging port cannot be read, never going on unrefused', async () => {
      // Arrange
      const office = listeningOffice();
      const stops: string[] = [];
      const opened: string[] = [];
      const engines = enginesWith({
        office,
        chromePath: () => 'chrome',
        launch: async () =>
          Ok({
            endpoint: 'ws://x',
            exited: Promise.resolve(),
            stop: () => void stops.push('stop'),
          }),
        connect: async (endpoint) => {
          opened.push(endpoint);
          return Ok(fakeChrome());
        },
      });

      // Act
      const [engine, failure] = await engines.launch('/p', listener());

      // Assert
      expect([engine, failure, stops, opened, office.refusedPorts()]).toEqual([
        undefined,
        new BrowserFailure('The browser started without a debugging port the office can read.'),
        ['stop'],
        [],
        [4517],
      ]);
    });

    it('stops Chrome when its DevTools cannot be reached', async () => {
      // Arrange
      const stops: string[] = [];
      const engines = enginesWith({
        chromePath: () => 'chrome',
        launch: async () =>
          Ok({
            endpoint: 'ws://127.0.0.1:9222/x',
            exited: Promise.resolve(),
            stop: () => void stops.push('stop'),
          }),
        connect: async () => Fail(new BrowserFailure('The browser could not be reached.')),
      });

      // Act
      const [, failure] = await engines.launch('/p', listener());

      // Assert
      expect([failure, stops]).toEqual([
        new BrowserFailure('The browser could not be reached.'),
        ['stop'],
      ]);
    });

    it('closes a browser that would not let itself be followed', async () => {
      // Arrange
      const socket = fakeChrome({ 'Target.setDiscoverTargets': { error: 'Old Chrome' } });
      const engines = enginesWith({
        chromePath: () => 'chrome',
        launch: async () =>
          Ok({
            endpoint: 'ws://127.0.0.1:9222/x',
            exited: Promise.resolve(),
            stop: () => undefined,
          }),
        connect: async () => Ok(socket),
      });

      // Act
      const [, failure] = await engines.launch('/p', listener());

      // Assert
      expect([failure, socket.closed]).toEqual([new BrowserFailure('Old Chrome'), true]);
    });

    it('keeps going when Chrome will not list its pages', async () => {
      // Act
      const { socket } = await started(fakeChrome({ 'Target.getTargets': { error: 'No' } }));

      // Assert
      expect(socket.methods()).toEqual([
        'Target.setDiscoverTargets',
        'Target.setAutoAttach',
        'Target.getTargets',
      ]);
    });

    describe('on this computer', () => {
      let folder: string;

      beforeEach(() => {
        folder = mkdtempSync(join(tmpdir(), 'xpo-engines-'));
      });

      afterEach(() => {
        vi.unstubAllEnvs();
        rmSync(folder, { recursive: true, force: true });
      });

      it('uses the Chrome it is told to use', async () => {
        // Arrange
        const chrome = join(folder, 'chrome');
        writeFileSync(chrome, '');
        vi.stubEnv('CUBO_CHROME', chrome);
        const launched: string[] = [];
        const engines = enginesWith({
          launch: async (path) => {
            launched.push(path);
            return Fail(new BrowserFailure('stop here'));
          },
        });

        // Act
        await engines.launch(join(folder, 'profile'), listener());

        // Assert
        expect(launched).toEqual([chrome]);
      });

      it('says when the Chrome it found is not a program', async () => {
        // Arrange
        const engines = enginesWith({ chromePath: () => join(folder, 'missing-chrome') });

        // Act
        const [, failure] = await engines.launch(join(folder, 'profile'), listener());

        // Assert
        expect(failure?.message).toMatch(/^Chrome would not start: spawn .*missing-chrome ENOENT$/);
      });

      it('says when nothing listens where Chrome said', async () => {
        // Arrange
        const engines = enginesWith({
          chromePath: () => 'chrome',
          launch: async () =>
            Ok({
              endpoint: 'ws://127.0.0.1:1/devtools/browser/x',
              exited: Promise.resolve(),
              stop: () => undefined,
            }),
        });

        // Act
        const [, failure] = await engines.launch(join(folder, 'profile'), listener());

        // Assert
        expect(failure).toEqual(new BrowserFailure('The browser could not be reached.'));
      });

      it('deletes a profile it forgets', async () => {
        // Arrange
        const profile = join(folder, 'profile');
        mkdirSync(profile);
        writeFileSync(join(profile, 'Cookies'), 'cookies');

        // Act
        await enginesWith().forget(profile);

        // Assert
        expect(existsSync(profile)).toBe(false);
      });
    });

    it('forgets a profile by deleting it', async () => {
      // Arrange
      const removed: string[] = [];
      const engines = enginesWith({ remove: async (path) => void removed.push(path) });

      // Act
      await engines.forget('/profiles/floor-1');

      // Assert
      expect(removed).toEqual(['/profiles/floor-1']);
    });
  });

  describe('a page held', () => {
    const SCRIPTS = { says: 'cuboSaid', top: 'TOP', other: 'OTHER', release: 'RELEASE' };
    const AT_START = { source: 'AT_START', worldName: 'cubo' };

    /** A Chrome whose pages have one frame each, and tell of its world once Runtime is on. */
    function framing() {
      const socket: FakeCdpSocket = new FakeCdpSocket((call) => {
        const session = call.sessionId ?? '';
        const frame = session === 'session-1' ? 'target-1' : 'apart';
        if (call.method === 'Target.createTarget') return { targetId: 'target-1' };
        if (call.method === 'Target.attachToTarget') return { sessionId: 'session-1' };
        if (call.method === 'Page.getFrameTree') return { frameTree: { frame: { id: frame } } };
        if (call.method === 'Runtime.enable')
          socket.emit(
            'Runtime.executionContextCreated',
            {
              context: {
                id: 1,
                uniqueId: `unique-${frame}`,
                name: 'cubo',
                auxData: { type: 'isolated', frameId: frame },
              },
            },
            session,
          );
        return {};
      });
      return socket;
    }

    const attached = (socket: FakeCdpSocket, sessionId: string, type: string, parent?: string) =>
      socket.emit(
        'Target.attachedToTarget',
        {
          sessionId,
          waitingForDebugger: true,
          targetInfo: { targetId: type === 'page' ? 'target-1' : sessionId, type },
        },
        parent,
      );

    const sentOn = (socket: FakeCdpSocket, sessionId: string) =>
      socket.sent
        .filter((call) => call.sessionId === sessionId)
        .map((call) => [call.method, call.params] as const);

    it.each(['page', 'iframe'])(
      'gives a %s its start script before it goes on, without waiting for the answer',
      async (type) => {
        // Arrange
        const socket = new FakeCdpSocket((call) =>
          call.method === 'Page.addScriptToEvaluateOnNewDocument' || call.method === 'Page.enable'
            ? undefined
            : {},
        );
        await started(socket);

        // Act
        attached(socket, 'guard-1', type);
        await flush();

        // Assert
        const methods = sentOn(socket, 'guard-1').map(([method]) => method);
        expect([
          sentOn(socket, 'guard-1')[1],
          methods.indexOf('Page.addScriptToEvaluateOnNewDocument') <
            methods.indexOf('Runtime.runIfWaitingForDebugger'),
        ]).toEqual([['Page.addScriptToEvaluateOnNewDocument', AT_START], true]);
      },
    );

    it('holds the page and its frames of other sites, those that come meanwhile too', async () => {
      // Arrange
      const socket = framing();
      const { page } = await aPage(socket);
      attached(socket, 'guard-1', 'page');
      attached(socket, 'frame-1', 'iframe', 'guard-1');
      attached(socket, 'elsewhere', 'iframe', 'other-page');
      await flush();

      // Act
      const [held, failure] = await page.hold(SCRIPTS, () => undefined);
      attached(socket, 'frame-2', 'iframe', 'frame-1');
      await flush();
      await held!.release();
      attached(socket, 'frame-3', 'iframe', 'guard-1');
      await flush();

      // Assert
      const ran = socket.sent
        .filter((call) => call.method === 'Runtime.evaluate')
        .map((call) => `${call.sessionId} ${call.params.expression}`);
      const registered = socket.sent
        .filter((call) => call.params.source === 'OTHER')
        .map((call) => call.sessionId);
      expect([failure, ran, registered]).toEqual([
        undefined,
        [
          'session-1 TOP',
          'frame-1 OTHER',
          'session-1 RELEASE',
          'frame-1 RELEASE',
          'frame-2 RELEASE',
        ],
        ['session-1', 'frame-1', 'frame-2'],
      ]);
    });

    it.each<[string, string, Record<string, unknown>, string, boolean]>([
      [
        'its document changed',
        'Page.frameNavigated',
        { frame: { id: 'target-1' } },
        'session-1',
        false,
      ],
      [
        'one of its frames changed document',
        'Page.frameNavigated',
        { frame: { id: 'inner', parentId: 'target-1' } },
        'session-1',
        true,
      ],
      [
        'a frame of another site changed document',
        'Page.frameNavigated',
        { frame: { id: 'frame-1' } },
        'frame-1',
        true,
      ],
      [
        'it moved within its document',
        'Page.navigatedWithinDocument',
        { frameId: 'target-1' },
        'session-1',
        true,
      ],
    ])(
      'says whether a held page is intact once %s',
      async (_case, method, params, session, intact) => {
        // Arrange
        const socket = framing();
        const { page } = await aPage(socket);
        attached(socket, 'guard-1', 'page');
        attached(socket, 'frame-1', 'iframe', 'guard-1');
        await flush();
        const [held] = await page.hold(SCRIPTS, () => undefined);

        // Act
        socket.emit(method, params, session);

        // Assert
        expect(held!.intact()).toBe(intact);
      },
    );

    it.each<[string, 'before' | 'during', boolean]>([
      ['before it was held', 'before', true],
      ['as it was being held', 'during', false],
    ])('says whether a page is intact that changed document %s', async (_case, when, intact) => {
      // Arrange
      const socket = framing();
      const { page } = await aPage(socket);
      const navigated = () =>
        socket.emit('Page.frameNavigated', { frame: { id: 'target-1' } }, 'session-1');
      if (when === 'before') navigated();

      // Act
      const holding = page.hold(SCRIPTS, () => undefined);
      if (when === 'during') navigated();
      const [held] = await holding;

      // Assert
      expect(held!.intact()).toBe(intact);
    });

    it('passes on what the guard says, while the page is held', async () => {
      // Arrange
      const socket = framing();
      const { page } = await aPage(socket);
      const said: string[] = [];
      const say = (name: string, payload: string) =>
        socket.emit('Runtime.bindingCalled', { name, payload }, 'session-1');

      // Act
      const [held] = await page.hold(SCRIPTS, (text) => said.push(text));
      say('cuboSaid', 'got');
      say('another', 'not this');
      await held!.release();
      say('cuboSaid', 'late');

      // Assert
      expect(said).toEqual(['got']);
    });

    it('keeps the later hold’s listener when an earlier one lets go late', async () => {
      // Arrange
      const socket = framing();
      const { page } = await aPage(socket);
      const said: string[] = [];
      const [first] = await page.hold(SCRIPTS, () => undefined);
      await page.hold(SCRIPTS, (text) => said.push(text));

      // Act
      await first!.release();
      socket.emit('Runtime.bindingCalled', { name: 'cuboSaid', payload: 'got' }, 'session-1');

      // Assert
      expect(said).toEqual(['got']);
    });

    it('says why a page could not be held', async () => {
      // Arrange
      const socket = fakeChrome({ 'Page.getFrameTree': { error: 'Target closed' } });
      const { page } = await aPage(socket);

      // Act
      const [held, failure] = await page.hold(SCRIPTS, () => undefined);

      // Assert
      expect([held, failure]).toEqual([undefined, expect.any(BrowserFailure)]);
    });

    it('holds the frames of a followed browser that attach for the hold', async () => {
      // Arrange
      const socket: FakeCdpSocket = new FakeCdpSocket((call) => {
        if (call.method === 'Target.getTargets')
          return { targetInfos: [{ targetId: 'theirs', type: 'page' }] };
        if (call.method === 'Target.attachToTarget') return { sessionId: 'session-1' };
        if (call.method === 'Target.setAutoAttach' && call.sessionId === 'session-1')
          attached(socket, 'frame-1', 'iframe', 'session-1');
        return {};
      });
      let followed: BrowserPage | undefined;
      const engines = enginesWith({ connect: async () => Ok(socket) });
      await engines.connect('ws://127.0.0.1:9/x', {
        ...listener(),
        opened: (page) => {
          followed = page;
        },
      });

      // Act
      await followed!.hold(SCRIPTS, () => undefined);

      // Assert
      expect(socket.sent.filter((call) => call.method === 'Page.getFrameTree')).toContainEqual(
        expect.objectContaining({ sessionId: 'frame-1' }),
      );
    });

    it('in a followed browser, is not intact after a frame attached while a dialog was open', async () => {
      // Arrange
      const socket: FakeCdpSocket = new FakeCdpSocket((call) => {
        if (call.method === 'Target.getTargets')
          return { targetInfos: [{ targetId: 'theirs', type: 'page' }] };
        if (call.method === 'Target.attachToTarget') return { sessionId: 'session-1' };
        if (call.method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'theirs' } } };
        if (call.method === 'Runtime.enable')
          socket.emit(
            'Runtime.executionContextCreated',
            {
              context: {
                id: 1,
                uniqueId: 'unique-theirs',
                name: 'cubo',
                auxData: { type: 'isolated', frameId: 'theirs' },
              },
            },
            'session-1',
          );
        return {};
      });
      let followed: BrowserPage | undefined;
      const engines = enginesWith({ connect: async () => Ok(socket) });
      await engines.connect('ws://127.0.0.1:9/x', {
        ...listener(),
        opened: (page) => {
          followed = page;
        },
      });
      const [held] = await followed!.hold(SCRIPTS, () => undefined);
      const dialog = { type: 'alert', message: 'x' };

      // Act
      socket.emit('Page.javascriptDialogOpening', dialog, 'session-1');
      attached(socket, 'late', 'iframe', 'session-1');
      await flush();
      socket.emit('Page.javascriptDialogClosed', {}, 'session-1');

      // Assert
      expect(held!.intact()).toBe(false);
    });

    it('in a followed browser, stops attaching to frames though a dialog is open at the release', async () => {
      // Arrange
      const socket: FakeCdpSocket = new FakeCdpSocket((call) => {
        if (call.method === 'Target.getTargets')
          return { targetInfos: [{ targetId: 'theirs', type: 'page' }] };
        if (call.method === 'Target.attachToTarget') return { sessionId: 'session-1' };
        if (call.method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'theirs' } } };
        if (call.method === 'Runtime.enable')
          socket.emit(
            'Runtime.executionContextCreated',
            {
              context: {
                id: 1,
                uniqueId: 'unique-theirs',
                name: 'cubo',
                auxData: { type: 'isolated', frameId: 'theirs' },
              },
            },
            'session-1',
          );
        return {};
      });
      let followed: BrowserPage | undefined;
      const engines = enginesWith({ connect: async () => Ok(socket) });
      await engines.connect('ws://127.0.0.1:9/x', {
        ...listener(),
        opened: (page) => {
          followed = page;
        },
      });
      const [held] = await followed!.hold(SCRIPTS, () => undefined);
      const dialog = { type: 'alert', message: 'x' };

      // Act
      socket.emit('Page.javascriptDialogOpening', dialog, 'session-1');
      await held!.release();

      // Assert
      expect(
        sentOn(socket, 'session-1')
          .filter(([method]) => method === 'Target.setAutoAttach')
          .at(-1),
      ).toEqual([
        'Target.setAutoAttach',
        { autoAttach: false, waitForDebuggerOnStart: false, flatten: true },
      ]);
    });

    it('in a followed browser, takes back the script for new documents though a dialog is open at the release', async () => {
      // Arrange
      const { socket, page } = await theirs();
      const [held] = await page.hold(SCRIPTS, () => undefined);
      socket.emit('Page.javascriptDialogOpening', { type: 'alert', message: 'hi' }, 'session-1');

      // Act
      await held!.release();

      // Assert
      expect(sentOn(socket, 'session-1').map(([method]) => method)).toContain(
        'Page.removeScriptToEvaluateOnNewDocument',
      );
    });

    it('in a followed browser, takes the hold off what it was put in though a dialog is open at the release', async () => {
      // Arrange
      const { socket, page } = await theirs();
      const [held] = await page.hold(SCRIPTS, () => undefined);
      socket.emit('Page.javascriptDialogOpening', { type: 'alert', message: 'hi' }, 'session-1');

      // Act
      await held!.release();

      // Assert
      expect(
        sentOn(socket, 'session-1')
          .filter(([method]) => method === 'Runtime.evaluate')
          .at(-1),
      ).toEqual([
        'Runtime.evaluate',
        { expression: SCRIPTS.release, uniqueContextId: 'unique-theirs' },
      ]);
    });

    /** A followed browser with one page, on `session-1`. */
    async function theirs(
      unanswered: (call: { method: string; sessionId?: string }) => boolean = () => false,
    ) {
      const socket: FakeCdpSocket = new FakeCdpSocket((call) => {
        if (unanswered(call)) return undefined;
        if (call.method === 'Target.getTargets')
          return { targetInfos: [{ targetId: 'theirs', type: 'page' }] };
        if (call.method === 'Target.attachToTarget') return { sessionId: 'session-1' };
        if (call.method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'theirs' } } };
        if (call.method === 'Runtime.enable')
          socket.emit(
            'Runtime.executionContextCreated',
            {
              context: {
                id: 1,
                uniqueId: 'unique-theirs',
                name: 'cubo',
                auxData: { type: 'isolated', frameId: 'theirs' },
              },
            },
            'session-1',
          );
        return {};
      });
      let followed: BrowserPage | undefined;
      const engines = enginesWith({ connect: async () => Ok(socket) });
      await engines.connect('ws://127.0.0.1:9/x', {
        ...listener(),
        opened: (page) => {
          followed = page;
        },
      });
      return { socket, page: followed! };
    }

    it('in a followed browser, lets a frame that joins a hold go on once its script is sent', async () => {
      // Arrange
      const { socket, page } = await theirs();
      await page.hold(SCRIPTS, () => undefined);

      // Act
      attached(socket, 'late', 'iframe', 'session-1');
      await flush();

      // Assert
      const methods = sentOn(socket, 'late').map(([method]) => method);
      expect(methods.slice(0, 7)).toEqual([
        'Target.setAutoAttach',
        'Page.enable',
        'Page.addScriptToEvaluateOnNewDocument',
        'Runtime.discardConsoleEntries',
        'Runtime.enable',
        'Runtime.addBinding',
        'Runtime.runIfWaitingForDebugger',
      ]);
    });

    it('in a followed browser, lets a frame go on though what was asked of it is not answered', async () => {
      // Arrange
      const { socket, page } = await theirs(
        (call) => call.sessionId === 'late' && call.method !== 'Runtime.runIfWaitingForDebugger',
      );
      await page.hold(SCRIPTS, () => undefined);

      // Act
      attached(socket, 'late', 'iframe', 'session-1');
      await flush();

      // Assert
      expect(sentOn(socket, 'late').map(([method]) => method)).toContain(
        'Runtime.runIfWaitingForDebugger',
      );
    });

    it('in a followed browser, lets what attached from a frame’s session go on', async () => {
      // Arrange
      const { socket, page } = await theirs();
      await page.hold(SCRIPTS, () => undefined);
      attached(socket, 'frame-1', 'iframe', 'session-1');
      await flush();

      // Act
      attached(socket, 'deeper', 'iframe', 'frame-1');
      await flush();

      // Assert
      expect(sentOn(socket, 'deeper').map(([method]) => method)).toContain(
        'Runtime.runIfWaitingForDebugger',
      );
    });

    it.each(['iframe', 'worker', 'service_worker'])(
      'in a followed browser, lets a %s that waits go on though nothing is held',
      async (type) => {
        // Arrange
        const { socket, page } = await theirs();
        const [held] = await page.hold(SCRIPTS, () => undefined);
        await held!.release();

        // Act
        attached(socket, 'late', type, 'session-1');
        await flush();

        // Assert
        expect(sentOn(socket, 'late').map(([method]) => method)).toEqual([
          'Runtime.runIfWaitingForDebugger',
        ]);
      },
    );

    it('in a followed browser, lets what waits go on while a dialog holds the page', async () => {
      // Arrange
      const { socket, page } = await theirs();
      await page.hold(SCRIPTS, () => undefined);
      socket.emit('Page.javascriptDialogOpening', { type: 'alert', message: 'x' }, 'session-1');

      // Act
      attached(socket, 'late', 'iframe', 'session-1');
      await flush();

      // Assert
      expect(sentOn(socket, 'late').map(([method]) => method)).toEqual([
        'Runtime.runIfWaitingForDebugger',
      ]);
    });

    it('in a followed browser, asks nothing of a target that does not wait', async () => {
      // Arrange
      const { socket } = await theirs();

      // Act
      socket.emit('Target.attachedToTarget', {
        sessionId: 'late',
        waitingForDebugger: false,
        targetInfo: { targetId: 'late', type: 'iframe' },
      });
      await flush();

      // Assert
      expect(sentOn(socket, 'late')).toEqual([]);
    });

    it.each<[string, boolean]>([
      ['one hold', false],
      ['another hold still under way', true],
    ])('in a followed browser, holds nothing of a worker, with %s', async (_case, another) => {
      // Arrange
      const socket: FakeCdpSocket = new FakeCdpSocket((call) => {
        if (call.method === 'Target.getTargets')
          return { targetInfos: [{ targetId: 'theirs', type: 'page' }] };
        if (call.method === 'Target.attachToTarget') return { sessionId: 'session-1' };
        if (call.method === 'Target.setAutoAttach' && call.params.autoAttach === true)
          attached(socket, 'worker-1', 'worker', 'session-1');
        if (call.method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'theirs' } } };
        if (call.method === 'Runtime.enable')
          socket.emit(
            'Runtime.executionContextCreated',
            {
              context: {
                id: 1,
                uniqueId: 'unique-theirs',
                name: 'cubo',
                auxData: { type: 'isolated', frameId: 'theirs' },
              },
            },
            'session-1',
          );
        return {};
      });
      let followed: BrowserPage | undefined;
      const engines = enginesWith({ connect: async () => Ok(socket) });
      await engines.connect('ws://127.0.0.1:9/x', {
        ...listener(),
        opened: (page) => {
          followed = page;
        },
      });
      const [first] = await followed!.hold(SCRIPTS, () => undefined);
      if (another) await followed!.hold(SCRIPTS, () => undefined);

      // Act
      await first!.release();

      // Assert
      expect([
        socket.sent.filter(
          (call) =>
            call.method === 'Page.addScriptToEvaluateOnNewDocument' &&
            call.sessionId === 'worker-1',
        ),
        socket.sent.filter(
          (call) => call.method === 'Target.setAutoAttach' && call.params?.autoAttach === false,
        ).length,
      ]).toEqual([[], another ? 0 : 1]);
    });

    it('does not stop attaching under a later hold when a release it gave up on goes on', async () => {
      // Arrange
      vi.useFakeTimers();
      let answer = () => {};
      let waits = false;
      const socket: FakeCdpSocket = new FakeCdpSocket((call) => {
        if (call.method === 'Target.getTargets')
          return { targetInfos: [{ targetId: 'theirs', type: 'page' }] };
        if (call.method === 'Target.attachToTarget') return { sessionId: 'session-1' };
        if (call.method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'theirs' } } };
        if (call.method === 'Runtime.enable')
          socket.emit(
            'Runtime.executionContextCreated',
            {
              context: {
                id: 1,
                uniqueId: 'unique-theirs',
                name: 'cubo',
                auxData: { type: 'isolated', frameId: 'theirs' },
              },
            },
            'session-1',
          );
        return {};
      });
      const send = socket.send.bind(socket);
      socket.send = (text) => {
        if (!waits || !text.includes('"expression":"RELEASE"')) return send(text);
        waits = false;
        answer = () => send(text);
      };
      let followed: BrowserPage | undefined;
      const engines = enginesWith({ connect: async () => Ok(socket) });
      await engines.connect('ws://127.0.0.1:9/x', {
        ...listener(),
        opened: (page) => {
          followed = page;
        },
      });
      const [first] = await followed!.hold(SCRIPTS, () => undefined);
      waits = true;
      const releasing = first!.release();
      await vi.advanceTimersByTimeAsync(ARM_LIMIT_MS);
      await releasing;
      await followed!.hold(SCRIPTS, () => undefined);

      // Act
      answer();
      await vi.advanceTimersByTimeAsync(0);

      // Assert
      expect(
        socket.sent.filter(
          (call) => call.method === 'Target.setAutoAttach' && call.params?.autoAttach === false,
        ),
      ).toEqual([]);
    });
  });

  describe('the address a frame shows', () => {
    /** A page whose script gives the element of the frame `frameId`, among the frames and targets given. */
    function framed(replies: Replies = {}) {
      const socket: FakeCdpSocket = new FakeCdpSocket((call) => {
        const scripted = replies[call.method];
        if (scripted) return typeof scripted === 'function' ? scripted(call.params) : scripted;
        if (call.method === 'Target.createTarget') return { targetId: 'target-1' };
        if (call.method === 'Target.attachToTarget') return { sessionId: 'session-1' };
        if (call.method === 'Page.createIsolatedWorld') return { executionContextId: 1 };
        if (call.method === 'Runtime.enable')
          socket.emit(
            'Runtime.executionContextCreated',
            {
              context: {
                id: 1,
                uniqueId: 'unique',
                name: 'cubo',
                auxData: { type: 'isolated', frameId: 'target-1' },
              },
            },
            'session-1',
          );
        if (call.method === 'Runtime.evaluate') return { result: { objectId: 'element' } };
        if (call.method === 'DOM.describeNode') return { node: { frameId: 'deep' } };
        // The element still has the focus, as the last question of a look finds.
        if (call.method === 'Runtime.callFunctionOn') return { result: { value: true } };
        if (call.method === 'Page.getFrameTree')
          return {
            frameTree: {
              frame: { id: 'target-1', url: 'https://shop.example/' },
              childFrames: [
                { frame: { id: 'other', url: 'https://other.example/' } },
                {
                  frame: { id: 'child', url: 'https://child.example/' },
                  childFrames: [
                    {
                      frame: {
                        id: 'deep',
                        url: 'https://deep.example/',
                        urlFragment: '#now',
                        loaderId: 'loaded-1',
                      },
                    },
                  ],
                },
              ],
            },
          };
        return {};
      });
      return socket;
    }

    const PAGE = { sessionId: 'session-1' };

    const addressIn = async (socket: FakeCdpSocket) => {
      const { page } = await aPage(socket);
      return page.framedAddress('ELEMENT');
    };

    it.each<[string, Replies, object | undefined]>([
      [
        'the frame tree’s, with the document loaded there',
        {},
        { address: 'https://deep.example/#now', loader: 'loaded-1' },
      ],
      [
        'the frame tree’s, which names no document',
        {
          'DOM.describeNode': { node: { frameId: 'other' } },
        },
        { address: 'https://other.example/' },
      ],
      [
        'its target’s, for a frame in no tree',
        {
          'DOM.describeNode': { node: { frameId: 'apart' } },
          'Target.getTargets': {
            targetInfos: [{ targetId: 'apart', url: 'https://apart.example/' }],
          },
        },
        { address: 'https://apart.example/' },
      ],
      [
        'none, for a frame nobody lists',
        { 'DOM.describeNode': { node: { frameId: 'x' } } },
        undefined,
      ],
      ['none, for an element that holds no frame', { 'DOM.describeNode': { node: {} } }, undefined],
      ['none, when the script gives no element', { 'Runtime.evaluate': { result: {} } }, undefined],
    ])('is %s', async (_case, replies, address) => {
      // Arrange
      const socket = framed(replies);

      // Act
      const [shown, failure] = await addressIn(socket);

      // Assert
      expect([shown, failure]).toEqual([address, undefined]);
    });

    /** A node that holds a closed root. */
    const ROOTED = {
      node: { localName: 'div', shadowRoots: [{ shadowRootType: 'closed', backendNodeId: 7 }] },
    };
    /**
     * A look at an element with closed roots inside one another: `inside` is what each answers of its focus, the
     * outermost first. An element found holds a root of its own while more answers follow.
     */
    const roots = (inside: readonly { result: object; node?: object }[]): Replies => {
      let asked = 0;
      return {
        'Runtime.evaluate': { result: { type: 'object', objectId: 'at-0' } },
        'DOM.describeNode': ({ objectId }) => {
          const depth = Number(String(objectId).slice(3));
          const node = depth ? inside[depth - 1]?.node : undefined;
          if (node) return { node };
          return depth < inside.length ? ROOTED : { node: { localName: 'input' } };
        },
        'DOM.resolveNode': { object: { objectId: 'root' } },
        // Asked for a value, it is the element asked whether it still has the focus; else a root for its own.
        'Runtime.callFunctionOn': ({ returnByValue }) => ({
          result: returnByValue ? { value: true } : inside[asked++]?.result,
        }),
      };
    };
    const found = (depth: number) => ({ result: { type: 'object', objectId: `at-${depth}` } });

    it.each<[string, Replies, string]>([
      ['there, on an element with no root', roots([]), 'there'],
      [
        'there, on an element whose roots are the browser’s own or open',
        {
          'Runtime.evaluate': { result: { objectId: 'at-0' } },
          'DOM.describeNode': {
            node: {
              localName: 'div',
              shadowRoots: [{ shadowRootType: 'user-agent' }, { shadowRootType: 'open' }],
            },
          },
        },
        'there',
      ],
      ['within, on a field in its closed root', roots([found(1)]), 'within'],
      ['within, on a field two closed roots deep', roots([found(1), found(2)]), 'within'],
      [
        'elsewhere, once it left a root inside its closed root',
        roots([found(1), { result: { value: false } }]),
        'elsewhere',
      ],
      [
        'there, on the element with nothing in its closed root focused',
        roots([{ result: { value: true } }]),
        'there',
      ],
      [
        'elsewhere, once it left the closed root',
        roots([{ result: { value: false } }]),
        'elsewhere',
      ],
      [
        'inside, on a frame in its closed root',
        roots([{ ...found(1), node: { localName: 'iframe' } }]),
        'inside',
      ],
      [
        'inside, on an object two roots deep',
        roots([found(1), { ...found(2), node: { localName: 'object' } }]),
        'inside',
      ],
      [
        'inside, as the script says',
        { 'Runtime.evaluate': { result: { value: 'inside' } } },
        'inside',
      ],
      [
        'elsewhere, as the script says',
        { 'Runtime.evaluate': { result: { value: false } } },
        'elsewhere',
      ],
    ])('says the focus is %s', async (_case, replies, expected) => {
      // Arrange
      const { page } = await aPage(framed(replies));

      // Act
      const [sight, failure] = await page.focusSight('ELEMENT');

      // Assert
      expect([sight, failure]).toEqual([expected, undefined]);
    });

    it.each<[string, Replies]>([
      ['the script cannot be run', { 'Runtime.evaluate': { error: 'gone' } }],
      ['no world can be made to read it in', { 'Page.createIsolatedWorld': { error: 'gone' } }],
      ['the element cannot be described', { ...roots([]), 'DOM.describeNode': { error: 'gone' } }],
      [
        'the root cannot be reached',
        { ...roots([found(1)]), 'DOM.resolveNode': { error: 'gone' } },
      ],
      [
        'the root cannot be asked',
        { ...roots([found(1)]), 'Runtime.callFunctionOn': { error: 'gone' } },
      ],
      ['the root does not answer', roots([{ result: {} }])],
      [
        'roots go on past what is looked through',
        roots(Array.from({ length: 20 }, (_, at) => found(at + 1))),
      ],
    ])('does not say where the focus is when %s', async (_case, replies) => {
      // Arrange
      const { page } = await aPage(framed(replies));

      // Act
      const [sight, failure] = await page.focusSight('ELEMENT');

      // Assert
      expect([sight, failure]).toEqual([undefined, expect.any(BrowserFailure)]);
    });

    it('does not say where the focus is when no world can be made to ask a root in', async () => {
      // Arrange: the first world asked for is the one the look itself is read in.
      let worlds = 0;
      const { page } = await aPage(
        framed({
          ...roots([found(1)]),
          'Page.createIsolatedWorld': () =>
            ++worlds > 1 ? { error: 'gone' } : { executionContextId: 1 },
        }),
      );

      // Act
      const [sight, failure] = await page.focusSight('ELEMENT');

      // Assert
      expect([sight, failure]).toEqual([undefined, expect.any(BrowserFailure)]);
    });

    /** An element with no root, which answers `last` when asked whether it still has the focus. */
    const plain = (last: Scripted): Replies => ({
      ...roots([]),
      'Runtime.callFunctionOn': () => last,
    });

    it.each<[string, Scripted, string]>([
      ['there, while the element still has it', { result: { value: true } }, 'there'],
      ['elsewhere, once it moved off the element', { result: { value: false } }, 'elsewhere'],
    ])(
      'asks last, of an ordinary field, and says the focus is %s',
      async (_case, last, expected) => {
        // Arrange
        const { page } = await aPage(framed(plain(last)));

        // Act
        const [sight, failure] = await page.focusSight('ELEMENT');

        // Assert
        expect([sight, failure]).toEqual([expected, undefined]);
      },
    );

    it.each<[string, Scripted]>([
      ['fails', { error: 'gone' }],
      ['gives no value', { result: {} }],
    ])('does not say where the focus is when the last question %s', async (_case, last) => {
      // Arrange
      const { page } = await aPage(framed(plain(last)));

      // Act
      const [sight, failure] = await page.focusSight('ELEMENT');

      // Assert
      expect([sight, failure]).toEqual([undefined, expect.any(BrowserFailure)]);
    });

    it('asks whether the element has the focus without waiting for its description', async () => {
      // Arrange: the description is held back.
      const socket = framed(roots([]));
      const send = socket.send.bind(socket);
      let description = '';
      let described: () => void = () => undefined;
      const asking = new Promise<void>((resolve) => (described = resolve));
      socket.send = (text) => {
        if (JSON.parse(text).method !== 'DOM.describeNode') return send(text);
        description = text;
        described();
      };
      const { page } = await aPage(socket);

      // Act
      const looking = page.focusSight('ELEMENT');
      // What is sent along with it has gone by the time this goes on.
      await asking;
      const asked = onSession(socket, 'Runtime.callFunctionOn').map(({ params }) => params);
      send(description);
      await looking;

      // Assert
      expect(asked).toEqual([expect.objectContaining({ objectId: 'at-0', returnByValue: true })]);
    });

    const thrown = { exceptionDetails: { text: 'Uncaught' } };
    const described = (node: unknown): Replies => ({
      ...roots([]),
      'DOM.describeNode': { node },
    });

    it.each<[string, Replies]>([
      ['the script throws', { 'Runtime.evaluate': { result: { objectId: 'at-0' }, ...thrown } }],
      ['there is no node', { ...roots([]), 'DOM.describeNode': {} }],
      ['the node is not one', described(null)],
      ['the node has no name', described({})],
      ['the node’s name is empty', described({ localName: '' })],
      ['the roots are no list', described({ localName: 'div', shadowRoots: null })],
      ['a root is not one', described({ localName: 'div', shadowRoots: [null] })],
      ['a root has no type', described({ localName: 'div', shadowRoots: [{}] })],
      [
        'a root is of a type not known',
        described({ localName: 'div', shadowRoots: [{ shadowRootType: 'sealed' }] }),
      ],
      ['the last question throws', plain({ result: { value: true }, ...thrown })],
      [
        'asking a root throws',
        {
          ...roots([found(1)]),
          'Runtime.callFunctionOn': ({ returnByValue }) =>
            returnByValue ? { result: { value: true } } : { result: { value: true }, ...thrown },
        },
      ],
    ])('does not say where the focus is when %s', async (_case, replies) => {
      // Arrange
      const { page } = await aPage(framed(replies));

      // Act
      const [sight, failure] = await page.focusSight('ELEMENT');

      // Assert
      expect([sight, failure]).toEqual([undefined, expect.any(BrowserFailure)]);
    });

    it('asks each root in the office’s world, by the node the browser names', async () => {
      // Arrange
      const socket = framed(roots([found(1)]));
      const { page } = await aPage(socket);

      // Act
      await page.focusSight('ELEMENT');

      // Assert
      expect(onSession(socket, 'DOM.resolveNode').map(({ params }) => params)).toEqual([
        expect.objectContaining({ backendNodeId: 7, executionContextId: expect.any(Number) }),
      ]);
    });

    it.each<[string, Replies, object]>([
      [
        'with the document its own tree names',
        {},
        { address: 'https://apart.example/', loader: 'loaded-2' },
      ],
      [
        'by its address alone, when it cannot be attached to',
        { 'Target.attachToTarget': (params) => (params.targetId === 'apart' ? {} : PAGE) },
        { address: 'https://apart.example/' },
      ],
      [
        'by its address alone, when the attach is refused',
        {
          'Target.attachToTarget': (params) =>
            params.targetId === 'apart' ? { error: 'gone' } : PAGE,
        },
        { address: 'https://apart.example/' },
      ],
      [
        'by its address alone, when its tree cannot be read',
        { 'Page.getFrameTree': { error: 'gone' } },
        { address: 'https://apart.example/' },
      ],
    ])(
      'is read in a followed browser, for a frame in no tree of the page, %s',
      async (_case, replies, expected) => {
        // Arrange
        const socket: FakeCdpSocket = new FakeCdpSocket((call) => {
          const scripted = replies[call.method];
          if (scripted) return typeof scripted === 'function' ? scripted(call.params) : scripted;
          if (call.method === 'Target.getTargets')
            return {
              targetInfos: [
                { targetId: 'theirs', type: 'page' },
                { targetId: 'apart', type: 'iframe', url: 'https://apart.example/' },
              ],
            };
          if (call.method === 'Target.attachToTarget')
            return call.params.targetId === 'apart' ? { sessionId: 'look' } : PAGE;
          if (call.method === 'Page.createIsolatedWorld') return { executionContextId: 1 };
          if (call.method === 'Runtime.enable')
            socket.emit(
              'Runtime.executionContextCreated',
              {
                context: {
                  id: 1,
                  uniqueId: 'unique',
                  name: 'cubo',
                  auxData: { type: 'isolated', frameId: 'theirs' },
                },
              },
              'session-1',
            );
          if (call.method === 'Runtime.evaluate') return { result: { objectId: 'element' } };
          if (call.method === 'DOM.describeNode') return { node: { frameId: 'apart' } };
          if (call.method === 'Page.getFrameTree' && call.sessionId === 'look')
            return { frameTree: { frame: { id: 'apart', loaderId: 'loaded-2' } } };
          return {};
        });
        let followed: BrowserPage | undefined;
        const engines = enginesWith({ connect: async () => Ok(socket) });
        await engines.connect('ws://127.0.0.1:9/x', {
          ...listener(),
          opened: (page) => {
            followed = page;
          },
        });

        // Act
        const [shown] = await followed!.framedAddress('ELEMENT');

        // Assert
        const looked = onSession(socket, 'Page.getFrameTree').some(
          ({ sessionId }) => sessionId === 'look',
        );
        expect([shown, onSession(socket, 'Target.detachFromTarget')]).toEqual([
          expected,
          // What was attached to for the look is let go of.
          looked ? [{ params: { sessionId: 'look' }, sessionId: undefined }] : [],
        ]);
      },
    );

    it.each<[string, Replies]>([
      ['the page has no world of the office’s', { 'Page.createIsolatedWorld': { error: 'gone' } }],
      ['the script cannot be run', { 'Runtime.evaluate': { error: 'gone' } }],
      ['the element is gone', { 'DOM.describeNode': { error: 'gone' } }],
      [
        'the targets cannot be listed',
        {
          'DOM.describeNode': { node: { frameId: 'apart' } },
          'Page.getFrameTree': { error: 'gone' },
          'Target.getTargets': (() => {
            let asked = false;
            return () => {
              if (asked) return { error: 'gone' };
              asked = true;
              return { targetInfos: [] };
            };
          })(),
        },
      ],
    ])('cannot be said when %s', async (_case, replies) => {
      // Arrange
      const socket = framed(replies);

      // Act
      const [shown, failure] = await addressIn(socket);

      // Assert
      expect([shown, failure]).toEqual([undefined, expect.any(BrowserFailure)]);
    });
  });
});
