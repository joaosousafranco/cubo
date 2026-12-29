import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { FrameScripts } from '../../domain/models/Browser';
import { BrowserFailure } from '../../domain/models/BrowserFailure';
import { PageNotAnsweringFailure } from '../../domain/models/PageNotAnsweringFailure';
import { CdpFields, type Fields } from '../cdp-fields/CdpFields';
import { ARM_LIMIT_MS, ChromeFrameHold, type FrameHost } from './ChromeFrameHold';

const SCRIPTS: FrameScripts = {
  says: 'cuboSaid',
  top: 'TOP',
  other: 'OTHER',
  release: 'RELEASE',
};

type Frame = { readonly id: string; readonly parentId?: string; readonly children?: Frame[] };
type Sent = { readonly method: string; readonly params: Fields; readonly sessionId: string };

/** A page's sessions and frame trees, answering as Chrome does; a test scripts what differs. */
class FakeHost implements FrameHost {
  readonly pageId = 'page';
  followed = false;
  readonly sent: Sent[] = [];
  trees: Record<string, Frame[]> = { main: [{ id: 'page' }] };
  reply: (call: Sent) => Result<Fields, BrowserFailure> | 'never' | undefined = () => undefined;
  private contexts = 0;
  private added = 0;

  sessions() {
    return Object.keys(this.trees);
  }

  worldOf(frameId: string) {
    return frameId === 'worldless' ? undefined : `world-${frameId}`;
  }

  async send(method: string, params: Fields, sessionId: string) {
    const call = { method, params, sessionId };
    this.sent.push(call);
    const scripted = this.reply(call);
    if (scripted === 'never') return new Promise<never>(() => {});
    if (scripted) return scripted;
    if (method === 'Page.getFrameTree') {
      const [root, ...rest] = this.trees[sessionId]!;
      const node = ({ children = [], ...frame }: Frame): Fields => ({
        frame,
        childFrames: children.map(node),
      });
      return Ok({ frameTree: node({ ...root!, children: [...(root!.children ?? []), ...rest] }) });
    }
    if (method === 'Page.createIsolatedWorld') return Ok({ executionContextId: ++this.contexts });
    if (method === 'Page.addScriptToEvaluateOnNewDocument')
      return Ok({ identifier: `script-${++this.added}` });
    return Ok({});
  }

  ran(): string[] {
    return this.sent
      .filter(({ method }) => method === 'Runtime.evaluate')
      .map(
        ({ params, sessionId }) => `${sessionId} ${params.uniqueContextId} ${params.expression}`,
      );
  }

  of(method: string) {
    return this.sent.filter((call) => call.method === method);
  }
}

const holding = (host: FakeHost, scripts = SCRIPTS) =>
  new ChromeFrameHold(new CdpFields(), host, scripts);

describe('ChromeFrameHold', () => {
  it('registers for new documents, then holds every frame of every session', async () => {
    // Arrange
    const host = new FakeHost();
    host.trees = {
      main: [{ id: 'page', children: [{ id: 'child', parentId: 'page' }] }],
      apart: [{ id: 'other-site', parentId: 'page' }],
    };

    // Act
    const [, failure] = await holding(host).arm();

    // Assert
    expect([failure, host.ran()]).toEqual([
      undefined,
      ['main world-page TOP', 'main world-child OTHER', 'apart world-other-site OTHER'],
    ]);
    const first = host.sent.filter(({ sessionId }) => sessionId === 'main').map((c) => c.method);
    expect(first.indexOf('Page.addScriptToEvaluateOnNewDocument')).toBeLessThan(
      first.indexOf('Runtime.evaluate'),
    );
    expect(host.of('Page.addScriptToEvaluateOnNewDocument')[0]?.params).toEqual({
      source: 'OTHER',
      worldName: 'cubo',
    });
    expect(host.of('Runtime.addBinding')[0]?.params).toEqual({
      name: 'cuboSaid',
      executionContextName: 'cubo',
    });
    expect(host.of('Runtime.disable')).toHaveLength(2);
    expect(host.of('Target.setAutoAttach')).toEqual([]);
  });

  it('holds a frame made while the others were held', async () => {
    // Arrange
    const host = new FakeHost();
    host.reply = ({ method }) => {
      if (method === 'Runtime.evaluate')
        host.trees = { main: [{ id: 'page', children: [{ id: 'late', parentId: 'page' }] }] };
      return undefined;
    };

    // Act
    await holding(host).arm();

    // Assert
    expect(host.ran()).toEqual(['main world-page TOP', 'main world-late OTHER']);
  });

  it('releases every frame and takes its script for new documents back', async () => {
    // Arrange
    const host = new FakeHost();
    const [held] = await holding(host).arm();
    host.trees = { main: [{ id: 'page', children: [{ id: 'new', parentId: 'page' }] }] };
    host.sent.length = 0;

    // Act
    await held!.release();

    // Assert
    expect([
      host.of('Page.removeScriptToEvaluateOnNewDocument').map((c) => c.params),
      host.ran(),
    ]).toEqual([
      [{ identifier: 'script-1' }],
      ['main world-page RELEASE', 'main world-new RELEASE'],
    ]);
  });

  it('holds a frame’s target that comes during the hold, and none after it', async () => {
    // Arrange
    const host = new FakeHost();
    const hold = holding(host);
    const [held] = await hold.arm();

    // Act
    await hold.join('fresh');
    await held!.release();
    await hold.join('later');

    // Assert
    expect(host.of('Page.addScriptToEvaluateOnNewDocument').map((c) => c.sessionId)).toEqual([
      'main',
      'fresh',
    ]);
    expect(host.of('Page.removeScriptToEvaluateOnNewDocument').map((c) => c.sessionId)).toEqual([
      'main',
      'fresh',
    ]);
  });

  it('gives the frames inside the approved frame, and theirs, their own script', async () => {
    // Arrange
    const host = new FakeHost();
    host.trees = {
      main: [
        {
          id: 'page',
          children: [
            { id: 'not', parentId: 'page' },
            { id: 'yes', parentId: 'page', children: [{ id: 'deep', parentId: 'yes' }] },
          ],
        },
      ],
      apart: [{ id: 'far', parentId: 'deep' }],
    };
    host.reply = ({ method, params }) => {
      if (method === 'DOM.getFrameOwner')
        return Ok({ backendNodeId: params.frameId === 'yes' ? 7 : 8 });
      if (method === 'DOM.resolveNode')
        return Ok({ object: { objectId: `node-${params.backendNodeId}` } });
      if (method === 'Runtime.callFunctionOn')
        return Ok({ result: { value: params.objectId === 'node-7' } });
      return undefined;
    };

    // Act
    await holding(host, { ...SCRIPTS, within: { owner: 'OWNS', script: 'WITHIN' } }).arm();

    // Assert
    expect(host.ran()).toEqual([
      'main world-page TOP',
      'main world-not OTHER',
      'main world-yes WITHIN',
      'main world-deep WITHIN',
      'apart world-far WITHIN',
    ]);
    expect(host.of('Runtime.releaseObjectGroup')).not.toEqual([]);
  });

  it.each([
    ['the main frame cannot be held', 'page'],
    ['the main frame has no world', 'worldless'],
  ])('fails, and releases, when %s', async (_case, id) => {
    // Arrange
    const host = new FakeHost();
    Object.assign(host, { pageId: id });
    host.trees = { main: [{ id }] };
    host.reply = ({ method }) =>
      method === 'Runtime.evaluate' ? Fail(new BrowserFailure('gone')) : undefined;

    // Act
    const [held, failure] = await holding(host).arm();

    // Assert
    expect([held, failure, host.of('Page.removeScriptToEvaluateOnNewDocument').length]).toEqual([
      undefined,
      expect.any(BrowserFailure),
      1,
    ]);
  });

  it('fails, and releases, when the main frame cannot be listed', async () => {
    // Arrange
    const host = new FakeHost();
    host.reply = ({ method }) =>
      method === 'Page.getFrameTree' ? Fail(new BrowserFailure('detached')) : undefined;

    // Act
    const [held, failure] = await holding(host).arm();

    // Assert
    expect([held, failure]).toEqual([undefined, expect.any(BrowserFailure)]);
  });

  it('goes on past a frame that left as it was held', async () => {
    // Arrange: it is listed once, takes nothing, and is gone when the frames are listed again.
    const host = new FakeHost();
    host.trees = {
      main: [{ id: 'page', children: [{ id: 'leaving', parentId: 'page' }] }],
      gone: [{ id: 'detached' }],
    };
    host.reply = ({ method, params, sessionId }) => {
      if (method === 'Page.getFrameTree' && sessionId === 'gone')
        return Fail(new BrowserFailure('detached'));
      if (method === 'Page.createIsolatedWorld' && params.frameId === 'leaving') {
        host.trees = { main: [{ id: 'page' }] };
        return Fail(new BrowserFailure('No frame'));
      }
      return undefined;
    };

    // Act
    const [held] = await holding(host).arm();

    // Assert
    expect([held === undefined, host.ran()]).toEqual([false, ['main world-page TOP']]);
  });

  it('tries again a frame that did not take its script the first time', async () => {
    // Arrange
    const host = new FakeHost();
    host.trees = { main: [{ id: 'page', children: [{ id: 'slow', parentId: 'page' }] }] };
    let refused = 0;
    host.reply = ({ method, params }) =>
      method === 'Page.createIsolatedWorld' && params.frameId === 'slow' && refused++ === 0
        ? Fail(new BrowserFailure('navigating'))
        : undefined;

    // Act
    const [held] = await holding(host).arm();

    // Assert
    expect([held === undefined, host.ran()]).toEqual([
      false,
      ['main world-page TOP', 'main world-slow OTHER'],
    ]);
  });

  it('fails, and releases, when a frame that is still there cannot be held', async () => {
    // Arrange
    const host = new FakeHost();
    host.trees = { main: [{ id: 'page', children: [{ id: 'closed', parentId: 'page' }] }] };
    host.reply = ({ method, params }) =>
      method === 'Page.createIsolatedWorld' && params.frameId === 'closed'
        ? Fail(new BrowserFailure('refused'))
        : undefined;

    // Act
    const [held, failure] = await holding(host).arm();

    // Assert
    expect([held, failure, host.of('Page.removeScriptToEvaluateOnNewDocument').length]).toEqual([
      undefined,
      new BrowserFailure('A frame of the page could not be held.'),
      1,
    ]);
  });

  it('passes over a frame that leaves just after the frames are last listed', async () => {
    // Arrange
    const host = new FakeHost();
    host.trees = { main: [{ id: 'page', children: [{ id: 'leaving', parentId: 'page' }] }] };
    let refused = 0;
    host.reply = ({ method, params }) => {
      if (method !== 'Page.createIsolatedWorld' || params.frameId !== 'leaving') return undefined;
      if (++refused === 2) host.trees = { main: [{ id: 'page' }] };
      return Fail(new BrowserFailure('No frame'));
    };

    // Act
    const [held] = await holding(host).arm();

    // Assert
    expect([held === undefined, host.of('Page.getFrameTree').length]).toEqual([false, 3]);
  });

  it('releases once, whatever Chrome would not do for the hold', async () => {
    // Arrange: neither a script for new documents nor a frame’s element is to be had.
    const host = new FakeHost();
    host.trees = { main: [{ id: 'page', children: [{ id: 'child', parentId: 'page' }] }] };
    host.reply = ({ method }) =>
      method === 'Page.addScriptToEvaluateOnNewDocument' || method === 'DOM.getFrameOwner'
        ? Fail(new BrowserFailure('no'))
        : undefined;
    const [held] = await holding(host, {
      ...SCRIPTS,
      within: { owner: 'OWNS', script: 'WITHIN' },
    }).arm();
    const armed = host.ran();

    // Act
    await held!.release();
    await held!.release();

    // Assert
    expect([
      armed,
      host.of('Page.removeScriptToEvaluateOnNewDocument').map((c) => c.params),
    ]).toEqual([['main world-page TOP', 'main world-child OTHER'], [{ identifier: '' }]]);
  });

  it('gives a frame that does not answer a limited time, then fails and releases', async () => {
    // Arrange
    vi.useFakeTimers();
    const host = new FakeHost();
    host.reply = ({ method, params }) =>
      method === 'Runtime.evaluate' && params.expression === 'TOP' ? 'never' : undefined;
    let settled: unknown;
    const arming = holding(host).arm();
    void arming.then((result) => {
      settled = result;
    });

    // Act
    await vi.advanceTimersByTimeAsync(ARM_LIMIT_MS - 1);
    const early = settled;
    await vi.advanceTimersByTimeAsync(1);
    const [, failure] = await arming;

    // Assert
    expect([early, failure, host.ran().at(-1)]).toEqual([
      undefined,
      new PageNotAnsweringFailure(),
      'main world-page RELEASE',
    ]);
  });

  it('does not wait for good on a release the page does not answer', async () => {
    // Arrange
    vi.useFakeTimers();
    const host = new FakeHost();
    host.reply = ({ method, params }) =>
      method === 'Runtime.evaluate' && params.expression === 'RELEASE' ? 'never' : undefined;
    const [held] = await holding(host).arm();
    let released = false;

    // Act
    void held!.release().then(() => {
      released = true;
    });
    await vi.advanceTimersByTimeAsync(ARM_LIMIT_MS);

    // Assert
    expect(released).toBe(true);
  });

  it('has a followed browser attach to the frames of other sites, to hold them', async () => {
    // Arrange
    const host = new FakeHost();
    host.followed = true;

    // Act
    await holding(host).arm();

    // Assert
    expect(host.of('Target.setAutoAttach').map((c) => c.params)[0]).toEqual({
      autoAttach: true,
      waitForDebuggerOnStart: false,
      flatten: true,
    });
  });
});
