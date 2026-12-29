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
type Sent = {
  readonly method: string;
  readonly params: Fields;
  readonly sessionId: string;
  readonly undoes?: boolean;
};

/** A page's sessions and frame trees, answering as Chrome does; a test scripts what differs. */
class FakeHost implements FrameHost {
  readonly pageId = 'page';
  followed = false;
  shared = false;
  othersHold() {
    return this.shared;
  }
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

  async send(method: string, params: Fields, sessionId: string, undoes?: boolean) {
    const call = { method, params, sessionId, ...(undoes ? { undoes } : {}) };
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

const NOT_REGISTERED = new BrowserFailure('A frame of the page could not be held.');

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

  it.each<[string, boolean, string[], object]>([
    [
      'a followed browser attaches to its frames and turns its page events on, then runs the script at once too',
      true,
      [
        'Target.setAutoAttach',
        'Page.enable',
        'Page.addScriptToEvaluateOnNewDocument',
        'Runtime.discardConsoleEntries',
        'Runtime.enable',
        'Runtime.addBinding',
      ],
      { source: 'OTHER', worldName: 'cubo', runImmediately: true },
    ],
    [
      'a browser the office started only registers the script',
      false,
      [
        'Page.addScriptToEvaluateOnNewDocument',
        'Runtime.discardConsoleEntries',
        'Runtime.enable',
        'Runtime.addBinding',
      ],
      { source: 'OTHER', worldName: 'cubo' },
    ],
  ])('for a frame that attaches, %s', async (_case, followed, methods, params) => {
    // Arrange
    const host = new FakeHost();
    host.followed = followed;

    // Act
    await holding(host).join('fresh');

    // Assert
    expect([
      host.sent.map(({ method }) => method),
      host.of('Page.addScriptToEvaluateOnNewDocument')[0]?.params,
    ]).toEqual([methods, params]);
  });

  it('has a frame that attaches say what it holds back, asking all of it before it first waits', () => {
    // Arrange
    const host = new FakeHost();

    // Act: not waited for, as a frame held at its start is let go on right after.
    void holding(host).join('fresh');

    // Assert
    expect(host.sent.map(({ method }) => method)).toEqual([
      'Page.addScriptToEvaluateOnNewDocument',
      'Runtime.discardConsoleEntries',
      'Runtime.enable',
      'Runtime.addBinding',
    ]);
  });

  it('does not wait for the page events of a frame before it registers', async () => {
    // Arrange
    const host = new FakeHost();
    host.followed = true;
    host.reply = ({ method }) => (method === 'Page.enable' ? 'never' : undefined);

    // Act
    await holding(host).join('fresh');

    // Assert
    expect(host.of('Page.addScriptToEvaluateOnNewDocument')).toHaveLength(1);
  });

  it('holds a frame that took the place of one that left during the last look', async () => {
    // Arrange: as many sessions after it as before.
    const host = new FakeHost();
    host.trees = { main: [{ id: 'page' }], first: [{ id: 'leaving', parentId: 'page' }] };
    let looks = 0;
    host.reply = ({ method, sessionId }) => {
      if (method === 'Page.getFrameTree' && sessionId === 'main' && ++looks === 2) {
        delete host.trees.first;
        host.trees.second = [{ id: 'arrived', parentId: 'page' }];
      }
      // Chrome lists nothing for a session that has left.
      return host.trees[sessionId] ? undefined : Fail(new BrowserFailure('detached'));
    };

    // Act
    const [, failure] = await holding(host).arm();

    // Assert
    expect([failure, host.ran().at(-1)]).toEqual([undefined, 'second world-arrived OTHER']);
  });

  it.each([3, 4])(
    'holds frames %i sites deep, each attached as the one above it is',
    async (depth) => {
      // Arrange: each look reaches one site further.
      const host = new FakeHost();
      host.followed = true;
      host.reply = ({ method, params, sessionId }) => {
        const level = Number(sessionId.replace('level-', '')) || 0;
        if (method === 'Target.setAutoAttach' && params.autoAttach === true && level < depth)
          host.trees[`level-${level + 1}`] ??= [{ id: `frame-${level + 1}`, parentId: 'page' }];
        return undefined;
      };

      // Act
      const [, failure] = await holding(host).arm();

      // Assert
      expect([failure, host.ran().at(-1)]).toEqual([
        undefined,
        `level-${depth} world-frame-${depth} OTHER`,
      ]);
    },
  );

  it('stops looking for deeper frames once its time is up', async () => {
    // Arrange: a page that attaches another frame at every look.
    vi.useFakeTimers();
    const host = new FakeHost();
    let looks = 0;
    host.send = async function (method: string, params: Fields, sessionId: string) {
      if (method === 'Page.getFrameTree' && sessionId === 'main') {
        this.trees[`more-${++looks}`] = [{ id: `more-${looks}`, parentId: 'page' }];
        await new Promise((resolve) => setTimeout(resolve, ARM_LIMIT_MS / 4));
      }
      return FakeHost.prototype.send.call(this, method, params, sessionId);
    };
    const arming = holding(host).arm();
    // As long again for the release, which looks at the frames too.
    await vi.advanceTimersByTimeAsync(ARM_LIMIT_MS * 2);
    const [, failure] = await arming;
    const settled = looks;

    // Act
    await vi.advanceTimersByTimeAsync(ARM_LIMIT_MS);

    // Assert
    expect([failure, looks]).toEqual([new PageNotAnsweringFailure(), settled]);
  });

  it.each<[string, boolean, BrowserFailure | undefined]>([
    ['refuses the hold, when the frame is still attached', false, NOT_REGISTERED],
    ['does not count, when the frame has gone', true, undefined],
  ])('a script for new documents that was not registered %s', async (_case, gone, expected) => {
    // Arrange
    const host = new FakeHost();
    host.trees = { main: [{ id: 'page' }], apart: [{ id: 'other-site', parentId: 'page' }] };
    host.reply = ({ method, sessionId }) => {
      if (method !== 'Page.addScriptToEvaluateOnNewDocument' || sessionId !== 'apart')
        return undefined;
      if (gone) delete host.trees.apart;
      return Fail(new BrowserFailure('no'));
    };

    // Act
    const [, failure] = await holding(host).arm();

    // Assert
    expect(failure).toEqual(expected);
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
    // Arrange: a frame’s element is not to be had.
    const host = new FakeHost();
    host.trees = { main: [{ id: 'page', children: [{ id: 'child', parentId: 'page' }] }] };
    host.reply = ({ method }) =>
      method === 'DOM.getFrameOwner' ? Fail(new BrowserFailure('no')) : undefined;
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
    ]).toEqual([['main world-page TOP', 'main world-child OTHER'], [{ identifier: 'script-1' }]]);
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

  it.each<[string, string]>([
    ['cannot be listed', 'Page.getFrameTree'],
    ['cannot be reached', 'Page.createIsolatedWorld'],
  ])(
    'releases a frame it held where it held it, when the frame %s by then',
    async (_case, broken) => {
      // Arrange
      const host = new FakeHost();
      host.trees = { main: [{ id: 'page', children: [{ id: 'child', parentId: 'page' }] }] };
      const [held] = await holding(host).arm();
      host.reply = ({ method }) =>
        method === broken ? Fail(new BrowserFailure('A dialog is open.')) : undefined;
      host.sent.length = 0;

      // Act
      await held!.release();

      // Assert
      expect([
        host.ran(),
        host.sent.filter((call) => call.undoes).map((call) => call.method),
      ]).toEqual([
        ['main world-page RELEASE', 'main world-child RELEASE'],
        ['Runtime.evaluate', 'Runtime.evaluate'],
      ]);
    },
  );

  it('releases where a script was sent, though it was not answered', async () => {
    // Arrange: a dialog that opens as the frame is held keeps its answer, not the script.
    const host = new FakeHost();
    host.reply = ({ method, params }) => {
      if (method !== 'Runtime.evaluate' || params.expression !== 'TOP') return undefined;
      host.reply = (call) =>
        call.method === 'Page.getFrameTree' ? Fail(new BrowserFailure('A dialog.')) : undefined;
      return Fail(new BrowserFailure('A dialog.'));
    };

    // Act
    await holding(host).arm();

    // Assert
    expect(host.ran()).toEqual(['main world-page TOP', 'main world-page RELEASE']);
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
      waitForDebuggerOnStart: true,
      flatten: true,
      filter: [{ type: 'iframe' }],
    });
  });

  const threw = Ok({ exceptionDetails: { text: 'Uncaught' } });
  const NOT_HELD = new BrowserFailure('A frame of the page could not be held.');
  const withChild = (id: string): Record<string, Frame[]> => ({
    main: [{ id: 'page', children: [{ id, parentId: 'page' }] }],
  });

  it.each([
    ['a frame', 'child', NOT_HELD],
    ['the main frame', 'page', NOT_HELD],
  ])('does not count %s as held when its script threw', async (_case, id, expected) => {
    // Arrange
    const host = new FakeHost();
    host.trees = withChild('child');
    host.reply = ({ method, params }) =>
      method === 'Runtime.evaluate' &&
      params.uniqueContextId === `world-${id}` &&
      params.expression !== 'RELEASE'
        ? threw
        : undefined;

    // Act
    const [held, failure] = await holding(host).arm();

    // Assert
    expect([held, failure]).toEqual([undefined, expected]);
  });

  it('passes over a frame that replaced one which took no script', async () => {
    // Arrange: each listing shows a new advert, none of which is there long enough to take the script.
    const host = new FakeHost();
    let adverts = 0;
    host.reply = ({ method, params }) => {
      if (method === 'Page.getFrameTree') host.trees = withChild(`advert-${++adverts}`);
      if (method === 'Page.createIsolatedWorld' && String(params.frameId).startsWith('advert'))
        return Fail(new BrowserFailure('No frame'));
      return undefined;
    };

    // Act
    const [held] = await holding(host).arm();

    // Assert
    expect(held).toBeDefined();
  });

  it('tries once more a frame that was navigating both times', async () => {
    // Arrange
    const host = new FakeHost();
    host.trees = withChild('busy');
    let refused = 0;
    host.reply = ({ method, params }) =>
      method === 'Page.createIsolatedWorld' && params.frameId === 'busy' && refused++ < 2
        ? Fail(new BrowserFailure('navigating'))
        : undefined;

    // Act
    const [held] = await holding(host).arm();

    // Assert
    expect([held === undefined, host.ran().at(-1)]).toEqual([false, 'main world-busy OTHER']);
  });

  it('fails when a frame first listed at the last look threw', async () => {
    // Arrange
    const host = new FakeHost();
    host.trees = withChild('first');
    let looks = 0;
    host.reply = ({ method, params }) => {
      if (method === 'Page.getFrameTree' && ++looks === 3)
        host.trees = {
          main: [
            {
              id: 'page',
              children: [
                { id: 'first', parentId: 'page' },
                { id: 'new', parentId: 'page' },
              ],
            },
          ],
        };
      if (method === 'Page.createIsolatedWorld' && params.frameId === 'first' && looks < 3)
        return Fail(new BrowserFailure('navigating'));
      if (method === 'Runtime.evaluate' && params.uniqueContextId === 'world-new') return threw;
      return undefined;
    };

    // Act
    const [, failure] = await holding(host).arm();

    // Assert
    expect(failure).toEqual(NOT_HELD);
  });

  it.each<[string, string]>([
    ['the listing of the frames', 'Page.getFrameTree'],
    ['the making of a world', 'Page.createIsolatedWorld'],
    ['the registering for new documents', 'Page.addScriptToEvaluateOnNewDocument'],
    ['a frame’s element', 'DOM.getFrameOwner'],
  ])('holds nothing more once given up, whenever %s answers', async (_case, slow) => {
    // Arrange
    vi.useFakeTimers();
    const host = new FakeHost();
    host.trees = withChild('child');
    let answer = () => {};
    const late = new Promise<Result<Fields, BrowserFailure>>((resolve) => {
      answer = () => resolve(Ok({ identifier: 'late', executionContextId: 1 }));
    });
    let waiting = false;
    host.send = async function (method: string, params: Fields, sessionId: string) {
      if (method === slow && !waiting) {
        waiting = true;
        this.sent.push({ method, params, sessionId });
        return late;
      }
      return FakeHost.prototype.send.call(this, method, params, sessionId);
    };
    const arming = holding(host, { ...SCRIPTS, within: { owner: 'OWNS', script: 'WITHIN' } }).arm();
    await vi.advanceTimersByTimeAsync(ARM_LIMIT_MS);
    await arming;
    const sent = host.sent.length;

    // Act
    answer();
    await vi.advanceTimersByTimeAsync(0);

    // Assert: what was under way may finish its look, and nothing is run or turned on or off.
    expect(
      host.sent
        .slice(sent)
        .filter(({ method }) =>
          /^(Runtime\.|Page\.addScript|Page\.createIsolatedWorld|Target\.)/.test(method),
        ),
    ).toEqual([]);
  });

  it.each<[string, boolean, boolean, number]>([
    ['a followed browser', true, false, 1],
    ['a followed browser another hold is using', true, true, 0],
    ['a browser the office started', false, false, 0],
  ])('stops attaching to frames on release in %s', async (_case, followed, shared, times) => {
    // Arrange
    const host = new FakeHost();
    Object.assign(host, { followed, shared });
    const [held] = await holding(host).arm();

    // Act
    await held!.release();

    // Assert
    expect(
      host.of('Target.setAutoAttach').filter(({ params }) => params.autoAttach === false),
    ).toHaveLength(times);
  });

  it('leaves the frames attached for a hold that begins while it is detaching', async () => {
    // Arrange: the newer hold begins as the first frame is being let go of.
    const host = new FakeHost();
    host.followed = true;
    host.trees = { main: [{ id: 'page' }], apart: [{ id: 'other-site', parentId: 'page' }] };
    const [held] = await holding(host).arm();
    host.reply = ({ method, params }) => {
      if (method === 'Target.setAutoAttach' && params.autoAttach === false) host.shared = true;
      return undefined;
    };

    // Act
    await held!.release();

    // Assert
    expect(
      host
        .of('Target.setAutoAttach')
        .filter(({ params }) => params.autoAttach === false)
        .map(({ sessionId }) => sessionId),
    ).toEqual(['apart']);
  });

  it('discards the page logs kept so far before it has Chrome tell of them', async () => {
    // Arrange
    const host = new FakeHost();

    // Act
    await holding(host).arm();

    // Assert
    const methods = host.sent.map(({ method }) => method);
    expect(methods.indexOf('Runtime.discardConsoleEntries')).toBeGreaterThan(-1);
    expect(methods.indexOf('Runtime.discardConsoleEntries')).toBeLessThan(
      methods.indexOf('Runtime.enable'),
    );
  });

  it('fails when a frame first listed at the last look takes no script and stays', async () => {
    // Arrange
    const host = new FakeHost();
    host.trees = withChild('first');
    let looks = 0;
    host.reply = ({ method, params }) => {
      if (method === 'Page.getFrameTree' && ++looks === 3) host.trees = withChild('new');
      if (method === 'Page.createIsolatedWorld' && params.frameId !== 'page')
        return Fail(new BrowserFailure('refused'));
      return undefined;
    };

    // Act
    const [, failure] = await holding(host).arm();

    // Assert
    expect(failure).toEqual(NOT_HELD);
  });
});

describe('ChromeFrameHold, whether it is still intact', () => {
  /** A followed page with a frame of another site, held, and one more of them about to join. */
  async function held(followed = true) {
    const host = new FakeHost();
    host.followed = followed;
    host.trees = { main: [{ id: 'page' }], other: [{ id: 'other', parentId: 'page' }] };
    const hold = holding(host);
    const [page] = await hold.arm();
    const join = () => {
      host.trees = { ...host.trees, late: [{ id: 'late', parentId: 'page' }] };
      return hold.join('late');
    };
    return { host, hold, page: page!, join };
  }

  it('is intact once every frame there is has been registered', async () => {
    // Arrange
    const { page, join } = await held();

    // Act
    await join();
    await Promise.resolve();

    // Assert
    expect(page.intact()).toBe(true);
  });

  it.each(['Target.setAutoAttach', 'Page.enable', 'Page.addScriptToEvaluateOnNewDocument'])(
    'is not intact while %s is unanswered for a frame that joins',
    async (waiting) => {
      // Arrange
      vi.useFakeTimers();
      const { host, page, join } = await held();
      host.reply = ({ method, sessionId }) =>
        method === waiting && sessionId === 'late' ? 'never' : undefined;

      // Act
      void join();
      await vi.advanceTimersByTimeAsync(0);

      // Assert
      expect(page.intact()).toBe(false);
    },
  );

  it.each(['Target.setAutoAttach', 'Page.enable', 'Page.addScriptToEvaluateOnNewDocument'])(
    'is not intact while a frame that would not take %s is there',
    async (failing) => {
      // Arrange
      const { host, page, join } = await held();
      host.reply = ({ method, sessionId }) =>
        method === failing && sessionId === 'late' ? Fail(new BrowserFailure('no')) : undefined;

      // Act
      await join();
      const there = page.intact();
      delete host.trees.late;

      // Assert
      expect([there, page.intact()]).toEqual([false, true]);
    },
  );

  it('is not intact once released', async () => {
    // Arrange
    const { page } = await held(false);

    // Act
    await page.release();

    // Assert
    expect(page.intact()).toBe(false);
  });

  it('fails when a frame there is will not attach to its own frames', async () => {
    // Arrange
    const host = new FakeHost();
    host.followed = true;
    host.trees = { main: [{ id: 'page' }], other: [{ id: 'other', parentId: 'page' }] };
    host.reply = ({ method, sessionId }) =>
      method === 'Target.setAutoAttach' && sessionId === 'other'
        ? Fail(new BrowserFailure('no'))
        : undefined;

    // Act
    const [, failure] = await holding(host).arm();

    // Assert
    expect(failure).toEqual(NOT_REGISTERED);
  });
});
