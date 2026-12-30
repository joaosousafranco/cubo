import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';

import { listeningOffice } from '../../../test/ListeningOffice';
import type { BrowserFrame } from '../../domain/models/Browser';
import { PageHeldByDialogFailure } from '../../domain/models/PageHeldByDialogFailure';
import type { BrowserPage } from '../../domain/ports/BrowserEngines';
import type { CdpSocket } from '../cdp-connection/CdpConnection';
import { CdpFields } from '../cdp-fields/CdpFields';
import { CdpSockets } from '../cdp-sockets/CdpSockets';
import { ChromeLocations } from '../chrome-locations/ChromeLocations';
import { ChromeProcess } from '../chrome-process/ChromeProcess';
import { ProfileHolders } from '../chrome-process/ProfileHolders';
import { NodeProcesses } from '../node-processes/NodeProcesses';
import { QuietRemover } from '../quiet-remover/QuietRemover';
import { ChromeBrowserEngines } from './ChromeBrowserEngines';

// Chrome's helper processes can outlive the browser and still write into its profile for a moment after it has
// ended, so the removal tries again on a folder that filled up meanwhile (ENOTEMPTY, EBUSY) rather than fail. The
// waits grow by 50 ms a try, about 1 s at most, well inside the test's own time.
const REMOVE_AGAIN = { recursive: true, force: true, maxRetries: 6, retryDelay: 50 };

const chrome = new ChromeLocations().find();

describe.skipIf(!chrome)('ChromeBrowserEngines with this computer’s Chrome', () => {
  it('opens a page, reads it, types into it, and draws it', async () => {
    // Arrange
    const folder = mkdtempSync(join(tmpdir(), 'xpo-real-chrome-'));
    const engines = new ChromeBrowserEngines(
      new ChromeLocations(),
      new ChromeProcess(new ProfileHolders(new NodeProcesses())),
      new CdpSockets(),
      new QuietRemover(),
      new CdpFields(),
      listeningOffice(),
      { atStart: '' },
    );
    const changes: string[] = [];
    const [engine, failure] = await engines.launch(join(folder, 'profile'), {
      changed: (_page, info) => changes.push(info.title),
      opened: () => undefined,
      closed: () => undefined,
      ended: () => undefined,
    });
    if (!engine) throw new Error(String(failure?.message));
    const html = '<title>XP test</title><input id="name" autofocus><p id="out"></p>';
    const [page] = await engine.newPage(`data:text/html,${encodeURIComponent(html)}`);
    if (!page) throw new Error('no page');
    const frames: BrowserFrame[] = [];
    const framed = new Promise<void>(
      (resolve) =>
        void page.watch(640, 480, 1, (frame) => {
          frames.push(frame);
          resolve();
        }),
    );

    // Act
    await framed;
    await page.evaluate('document.getElementById("name").focus()');
    await page.input({ kind: 'text', text: 'Ada' });
    const typed = await page.evaluate('document.getElementById("name").value');
    const title = await page.evaluate('document.title');
    const [shot] = await page.screenshot();
    await page.unwatch();
    await engine.close();
    rmSync(folder, REMOVE_AGAIN);

    // Assert
    expect({
      typed,
      title,
      shot: (shot ?? '').length > 100,
      frame: [frames[0]?.width, frames[0]?.height, (frames[0]?.data ?? '').length > 100],
    }).toEqual({
      typed: ['Ada', undefined],
      title: ['XP test', undefined],
      shot: true,
      frame: [640, 480, true],
    });
  });

  it.each([
    ['runs a script that never ends', 'for (;;);'],
    ['opens a dialog after every dialog', 'for (;;) alert(1);'],
  ])('ends the calls waiting on a tab that %s once it is closed', async (_case, script) => {
    // Arrange
    const folder = mkdtempSync(join(tmpdir(), 'xpo-real-chrome-'));
    const engines = new ChromeBrowserEngines(
      new ChromeLocations(),
      new ChromeProcess(new ProfileHolders(new NodeProcesses())),
      new CdpSockets(),
      new QuietRemover(),
      new CdpFields(),
      listeningOffice(),
      { atStart: '' },
    );
    const [engine, failure] = await engines.launch(join(folder, 'profile'), {
      changed: () => undefined,
      opened: () => undefined,
      closed: () => undefined,
      ended: () => undefined,
    });
    if (!engine) throw new Error(String(failure?.message));
    const [page] = await engine.newPage('data:text/html,<p>Busy</p>');
    if (!page) throw new Error('no page');
    const running = page.evaluate(script);

    // Act
    await page.close();
    const [, ended] = await running;
    await engine.close();
    rmSync(folder, REMOVE_AGAIN);

    // Assert
    expect(ended).toBeDefined();
  });

  it('looks at the point clicked in a pinch-zoomed page', async () => {
    // Arrange: a session of the test's own zooms the page, over the socket the engine uses.
    const folder = mkdtempSync(join(tmpdir(), 'xpo-real-chrome-'));
    const sockets = new CdpSockets();
    let zoom: () => void = () => undefined;
    const open = sockets.open.bind(sockets);
    vi.spyOn(sockets, 'open').mockImplementation(async (endpoint) => {
      const [socket, failure] = await open(endpoint);
      if (failure) return Fail(failure);
      const send = socket.send.bind(socket);
      socket.send = (text) => {
        const { method, sessionId } = JSON.parse(text) as { method: string; sessionId?: string };
        // The page's own session, not a worker's or a guard's.
        if (method === 'Page.enable')
          zoom = () => {
            // Numbers no call of the engine's has.
            let id = 0;
            const call = (method: string, params: object) =>
              send(JSON.stringify({ id: --id, sessionId, method, params }));
            call('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
          };
        send(text);
      };
      return Ok(socket);
    });
    const engines = new ChromeBrowserEngines(
      new ChromeLocations(),
      new ChromeProcess(new ProfileHolders(new NodeProcesses())),
      sockets,
      new QuietRemover(),
      new CdpFields(),
      listeningOffice(),
      { atStart: '' },
    );
    const [engine, failure] = await engines.launch(join(folder, 'profile'), {
      changed: () => undefined,
      opened: () => undefined,
      closed: () => undefined,
      ended: () => undefined,
    });
    if (!engine) throw new Error(String(failure?.message));
    const html = `<meta name="viewport" content="width=device-width"><button style="position:absolute;left:100px;top:100px;width:100px;height:40px">Pay</button>
<div id="h" style="position:absolute;left:300px;top:100px;width:100px;height:40px"></div>
<script>h.attachShadow({ mode: 'closed' }).innerHTML = '<b style="display:block;height:40px">x</b>';</script>`;
    const [page] = await engine.newPage(`data:text/html,${encodeURIComponent(html)}`);
    if (!page) throw new Error('no page');
    await page.evaluate('new Promise((done) => requestAnimationFrame(() => done()))');

    // Act
    zoom();
    const [scale] = await page.evaluate(
      'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(visualViewport.scale))))',
    );
    const found = [await page.beneath(150, 120), await page.beneath(350, 120)];
    await engine.close();
    rmSync(folder, REMOVE_AGAIN);

    // Assert
    expect([scale, found]).toEqual([2, [Ok('seen'), Ok('closed')]]);
  });

  it('leaves a dialog open in a browser it only follows, and does not hang on it', async () => {
    // Arrange: a browser that runs already, as an agent's own does.
    const folder = mkdtempSync(join(tmpdir(), 'xpo-real-chrome-'));
    const processes = new ChromeProcess(new ProfileHolders(new NodeProcesses()));
    const [running, unlaunched] = await processes.launch(chrome!, join(folder, 'profile'));
    if (!running) throw new Error(String(unlaunched?.message));
    const engines = new ChromeBrowserEngines(
      new ChromeLocations(),
      processes,
      new CdpSockets(),
      new QuietRemover(),
      new CdpFields(),
      listeningOffice(),
      { atStart: '' },
    );
    const [engine, failure] = await engines.connect(running.endpoint, {
      changed: () => undefined,
      opened: () => undefined,
      closed: () => undefined,
      ended: () => undefined,
    });
    if (!engine) throw new Error(String(failure?.message));
    const [page] = await engine.newPage('data:text/html,<title>Theirs</title>');
    if (!page) throw new Error('no page');

    // Act
    const asked = await page.evaluate(`confirm('Delete?')`);
    const next = await page.inspect('1');
    const open = page.takeDialogs();
    await engine.close();
    running.stop();
    await running.exited;
    rmSync(folder, REMOVE_AGAIN);

    // Assert
    const held = Fail(new PageHeldByDialogFailure());
    expect([asked, next, open]).toEqual([
      Fail(new PageHeldByDialogFailure('call')),
      held,
      [{ kind: 'confirm', message: 'Delete?', dismissed: false }],
    ]);
  });

  it('attaches to no worker of a browser it only follows while a page is held', async () => {
    // Arrange: a browser that runs already, with a page that registers a worker of its own.
    const folder = mkdtempSync(join(tmpdir(), 'xpo-real-chrome-'));
    const site = createServer((request, response) => {
      const script = request.url === '/worker.js';
      response
        .writeHead(200, { 'content-type': script ? 'text/javascript' : 'text/html' })
        .end(script ? '' : '<title>Worker</title>');
    });
    await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
    const { port } = site.address() as { port: number };
    const processes = new ChromeProcess(new ProfileHolders(new NodeProcesses()));
    const [running, unlaunched] = await processes.launch(chrome!, join(folder, 'profile'));
    if (!running) throw new Error(String(unlaunched?.message));
    const sockets = new CdpSockets();
    const attached: string[] = [];
    const open = sockets.open.bind(sockets);
    vi.spyOn(sockets, 'open').mockImplementation(async (endpoint) => {
      const [socket, failure] = await open(endpoint);
      if (failure) return Fail(failure);
      const onMessage = socket.onMessage.bind(socket);
      socket.onMessage = (listener) =>
        onMessage((text) => {
          const { method, params } = JSON.parse(text) as {
            method?: string;
            params?: { targetInfo?: { type: string } };
          };
          if (method === 'Target.attachedToTarget') attached.push(params!.targetInfo!.type);
          listener(text);
        });
      return Ok(socket);
    });
    const engines = new ChromeBrowserEngines(
      new ChromeLocations(),
      processes,
      sockets,
      new QuietRemover(),
      new CdpFields(),
      listeningOffice(),
      { atStart: '' },
    );
    let show: (page: BrowserPage) => void = () => undefined;
    const shown = new Promise<BrowserPage>((resolve) => (show = resolve));
    const [engine, failure] = await engines.connect(running.endpoint, {
      changed: () => undefined,
      opened: (page) => show(page),
      closed: () => undefined,
      ended: () => undefined,
    });
    if (!engine) throw new Error(String(failure?.message));
    const page = await shown;
    await page.navigate(`http://127.0.0.1:${port}/`);
    await page.evaluate(
      `new Promise((done) => document.readyState === 'complete' ? done() : (onload = done))`,
    );
    const [held, unheld] = await page.hold(
      { says: 'cuboSaid', top: '1', other: '1', release: '1' },
      () => undefined,
    );
    if (!held) throw new Error(String(unheld?.message));
    attached.length = 0;

    // Act
    const [ready] = await page.evaluate(
      `navigator.serviceWorker.register('/worker.js').then(() => navigator.serviceWorker.ready).then(() => true)`,
    );
    await held.release();
    await engine.close();
    running.stop();
    await running.exited;
    site.closeAllConnections();
    await new Promise((resolve) => site.close(resolve));
    rmSync(folder, REMOVE_AGAIN);

    // Assert
    expect([ready, attached.filter((type) => type !== 'page')]).toEqual([true, []]);
  });

  it('keeps pages, redirects, frames and scripts off the office’s own address, and not off other local servers', async () => {
    // Arrange: a stand-in for the office, and a site that redirects to it.
    const listen = (server: Server) =>
      new Promise<number>((resolve) =>
        server.listen(0, '127.0.0.1', () => {
          const address = server.address();
          resolve(typeof address === 'object' && address ? address.port : 0);
        }),
      );
    const reached: string[] = [];
    const office = createServer((request, response) => {
      reached.push(request.url ?? '');
      response.end('the office');
    });
    const officePort = await listen(office);
    const site = createServer((request, response) => {
      if (request.url === '/redirect')
        return response
          .writeHead(302, { location: `http://127.0.0.1:${officePort}/redirected` })
          .end();
      if (request.url === '/sw.js')
        return response
          .writeHead(200, { 'content-type': 'text/javascript' })
          .end(
            `onmessage = (e) => fetch('http://127.0.0.1:${officePort}/service-worker').then(() => e.source.postMessage('reached'), () => e.source.postMessage('blocked'))`,
          );
      return response.writeHead(200, { 'access-control-allow-origin': '*' }).end('the site');
    });
    const sitePort = await listen(site);
    const folder = mkdtempSync(join(tmpdir(), 'xpo-real-chrome-'));
    const addresses = listeningOffice();
    addresses.listening([officePort], ['127.0.0.1']);
    const engines = new ChromeBrowserEngines(
      new ChromeLocations(),
      new ChromeProcess(new ProfileHolders(new NodeProcesses())),
      new CdpSockets(),
      new QuietRemover(),
      new CdpFields(),
      addresses,
      { atStart: '' },
    );
    const [engine, failure] = await engines.launch(join(folder, 'profile'), {
      changed: () => undefined,
      opened: () => undefined,
      closed: () => undefined,
      ended: () => undefined,
    });
    if (!engine) throw new Error(String(failure?.message));
    const [page] = await engine.newPage('about:blank');
    if (!page) throw new Error('no page');
    const office_ = `http://127.0.0.1:${officePort}`;

    // Act: from a page of the site first, so a blocked request is the guard's doing and not an error page's.
    await page.navigate(`http://127.0.0.1:${sitePort}/page`);
    const [script] = await page.evaluate(
      `fetch('${office_}/script').then(() => 'reached', () => 'blocked')`,
    );
    const [frame] = await page.evaluate(
      `new Promise((resolve) => { const f = document.createElement('iframe'); f.onload = () => resolve('loaded'); f.src = '${office_}/frame'; document.body.append(f); })`,
    );
    const [worker] = await page.evaluate(
      `new Promise((resolve) => { const w = new Worker(URL.createObjectURL(new Blob(["fetch('${office_}/worker').then(() => postMessage('reached'), () => postMessage('blocked'))"]))); w.onmessage = (e) => resolve(e.data); })`,
    );
    const [serviceWorker] = await page.evaluate(
      `navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(() => new Promise((resolve) => { navigator.serviceWorker.onmessage = (e) => resolve(e.data); navigator.serviceWorker.controller ? navigator.serviceWorker.controller.postMessage('go') : navigator.serviceWorker.ready.then((r) => r.active.postMessage('go')); }))`,
    );
    const [other] = await page.evaluate(
      `fetch('http://127.0.0.1:${sitePort}/other').then((r) => r.text())`,
    );
    const [, redirected] = await page.navigate(`http://127.0.0.1:${sitePort}/redirect`);
    await engine.close();
    await new Promise((resolve) => office.close(resolve));
    await new Promise((resolve) => site.close(resolve));
    rmSync(folder, REMOVE_AGAIN);

    // Assert
    expect({
      redirected: redirected?.message.includes('ERR_BLOCKED_BY_CLIENT'),
      script,
      frame,
      worker,
      serviceWorker,
      other,
      reached,
    }).toEqual({
      redirected: true,
      script: 'blocked',
      frame: 'loaded',
      worker: 'blocked',
      serviceWorker: 'blocked',
      other: 'the site',
      reached: [],
    });
  });
  it('reads a sandboxed page in the office’s world, and never in a page’s own after a move to another site', async () => {
    // Arrange: two names of one local server are two sites, each with scripts of its own; the first is sandboxed.
    const site = createServer((request, response) =>
      response
        .writeHead(200, {
          'content-type': 'text/html',
          ...(request.url === '/sandbox' ? { 'content-security-policy': 'sandbox' } : {}),
        })
        .end(
          `<h1>Here</h1><script>window.ofThePage = 1</script>` +
            // Enough worlds of the page's own that a number left behind on the other site names one of them.
            `<iframe srcdoc="<script>window.ofThePage = 1</script>"></iframe>`.repeat(
              request.url === '/other' ? 40 : 12,
            ),
        ),
    );
    const port = await new Promise<number>((resolve) =>
      site.listen(0, () => {
        const address = site.address();
        resolve(typeof address === 'object' && address ? address.port : 0);
      }),
    );
    // Holds the script back once the world it goes to is known, while the page moves on, as a slow read would.
    let holding = false;
    let held: (send: () => void) => void = () => undefined;
    const sockets = new CdpSockets();
    const slow = mock<CdpSockets>({
      open: async (endpoint: string) => {
        const [socket, failure] = await sockets.open(endpoint);
        if (failure) return Fail(failure);
        return Ok<CdpSocket>({
          send: (text) => {
            if (holding && JSON.parse(text).method === 'Runtime.evaluate') {
              holding = false;
              held(() => socket.send(text));
            } else socket.send(text);
          },
          close: () => socket.close(),
          onClose: (listener) => socket.onClose(listener),
          onMessage: (listener) => socket.onMessage(listener),
        });
      },
    });
    const folder = mkdtempSync(join(tmpdir(), 'xpo-real-chrome-'));
    const engines = new ChromeBrowserEngines(
      new ChromeLocations(),
      new ChromeProcess(new ProfileHolders(new NodeProcesses())),
      slow,
      new QuietRemover(),
      new CdpFields(),
      listeningOffice(),
      { atStart: '' },
    );
    const [engine, failure] = await engines.launch(join(folder, 'profile'), {
      changed: () => undefined,
      opened: () => undefined,
      closed: () => undefined,
      ended: () => undefined,
    });
    if (!engine) throw new Error(String(failure?.message));
    const [page] = await engine.newPage('about:blank');
    if (!page) throw new Error('no page');
    const read = '[document.querySelector("h1")?.textContent, typeof window.ofThePage]';

    // Act
    await page.navigate(`http://localhost:${port}/sandbox`);
    const sandboxed = await page.inspect(read);
    await page.navigate(`http://localhost:${port}/plain`);
    const plain = await page.inspect(read);
    const waiting = new Promise<() => void>((resolve) => {
      held = resolve;
    });
    holding = true;
    const overtaken = page.inspect(read);
    const release = await waiting;
    await page.navigate(`http://127.0.0.1:${port}/other`);
    await page.evaluate(
      `new Promise((done) => document.readyState === 'complete' ? done() : addEventListener('load', done))`,
    );
    release();
    const late = await overtaken;
    await engine.close();
    site.closeAllConnections();
    await new Promise((resolve) => site.close(resolve));
    rmSync(folder, REMOVE_AGAIN);

    // Assert
    expect([sandboxed, plain, late[0]]).toEqual([
      [['Here', 'undefined'], undefined],
      [['Here', 'undefined'], undefined],
      undefined,
    ]);
  });

  it('keeps pages off the browser’s own debugging endpoint, over HTTP and over its WebSocket', async () => {
    // Arrange: a site, and the real Chrome's debugging address, taken from the launch.
    const site = createServer((_request, response) =>
      response.writeHead(200, { 'content-type': 'text/html' }).end('the site'),
    );
    const sitePort = await new Promise<number>((resolve) =>
      site.listen(0, '127.0.0.1', () => {
        const address = site.address();
        resolve(typeof address === 'object' && address ? address.port : 0);
      }),
    );
    const folder = mkdtempSync(join(tmpdir(), 'xpo-real-chrome-'));
    const realChrome = new ChromeProcess(new ProfileHolders(new NodeProcesses()));
    let endpoint = '';
    const engines = new ChromeBrowserEngines(
      new ChromeLocations(),
      mock<ChromeProcess>({
        launch: async (path: string, profileDir: string) => {
          const launched = await realChrome.launch(path, profileDir);
          endpoint = launched[0]?.endpoint ?? '';
          return launched;
        },
      }),
      new CdpSockets(),
      new QuietRemover(),
      new CdpFields(),
      listeningOffice(),
      { atStart: '' },
    );
    const [engine, failure] = await engines.launch(join(folder, 'profile'), {
      changed: () => undefined,
      opened: () => undefined,
      closed: () => undefined,
      ended: () => undefined,
    });
    if (!engine) throw new Error(String(failure?.message));
    const [page] = await engine.newPage('about:blank');
    if (!page) throw new Error('no page');
    const debugging = new URL(endpoint);
    const origin = `http://${debugging.host}`;

    // Act: from a page of the site, so a refusal is the guard's or Chrome's doing and not an error page's.
    await page.navigate(`http://127.0.0.1:${sitePort}/page`);
    const [version] = await page.evaluate(
      `fetch('${origin}/json/version', { mode: 'no-cors' }).then(() => 'reached', () => 'blocked')`,
    );
    const [list] = await page.evaluate(
      `fetch('${origin}/json/list', { mode: 'no-cors' }).then(() => 'reached', () => 'blocked')`,
    );
    const [socket] = await page.evaluate(
      `new Promise((resolve) => { const s = new WebSocket('ws://${debugging.host}${debugging.pathname}'); s.onopen = () => resolve('open'); s.onerror = () => resolve('blocked'); })`,
    );
    const [, navigation] = await page.navigate(`${origin}/json/version`);
    await engine.close();
    await new Promise((resolve) => site.close(resolve));
    rmSync(folder, REMOVE_AGAIN);

    // Assert
    expect({
      version,
      list,
      socket,
      navigation: navigation?.message.includes('ERR_BLOCKED_BY_CLIENT'),
    }).toEqual({
      version: 'blocked',
      list: 'blocked',
      socket: 'blocked',
      navigation: true,
    });
  });
});
