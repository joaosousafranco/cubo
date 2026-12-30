import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { build } from 'vite';
import { z } from 'zod';
import { aFloor } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { listeningOffice } from '../../../../test/ListeningOffice';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds } from '../../../../test/TestSystem';
import { CdpFields } from '../../../adapters/cdp-fields/CdpFields';
import { CdpSockets } from '../../../adapters/cdp-sockets/CdpSockets';
import { ChromeBrowserEngines } from '../../../adapters/chrome-browser-engines/ChromeBrowserEngines';
import { ARM_LIMIT_MS } from '../../../adapters/chrome-browser-engines/ChromeFrameHold';
import { ChromeLocations } from '../../../adapters/chrome-locations/ChromeLocations';
import { ChromeProcess } from '../../../adapters/chrome-process/ChromeProcess';
import { ProfileHolders } from '../../../adapters/chrome-process/ProfileHolders';
import { NodeProcesses } from '../../../adapters/node-processes/NodeProcesses';
import { QuietRemover } from '../../../adapters/quiet-remover/QuietRemover';
import type { OfficeDataFolder } from '../../../app/office-data-folder/OfficeDataFolder';
import type { BrowserTab } from '../../../domain/models/Browser';
import type { Floor } from '../../../domain/models/Floor';
import { FloorBrowsers } from '../../../domain/services/floor-browsers/FloorBrowsers';
import type {
  LiveAction,
  TaskTerminalAccess,
} from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import type { OfficeTool } from '../office-tool/OfficeTool';
import { ActionJudge } from './ActionJudge';
import { KeyGuard } from './KeyGuard';
import { PageScripts } from './PageScripts';
import { WebKeys } from './WebKeys';
import { WebTools } from './WebTools';

// Chrome's helper processes can outlive the browser and still write into its profile for a moment after it has
// ended, so the removal tries again on a folder that filled up meanwhile (ENOTEMPTY, EBUSY) rather than fail. The
// waits grow by 50 ms a try, about 1 s at most, well inside the test's own time.
const REMOVE_AGAIN = { recursive: true, force: true, maxRetries: 6, retryDelay: 50 };

const models = new TestModels();

const chrome = new ChromeLocations().find();

const FORM = `<title>Form</title>
<label for="n">Name</label><input id="n">
<select id="s" aria-label="Size"><option>S</option><option>L</option></select>
<button onclick="document.getElementById('out').textContent = 'Hello ' + n.value + ' ' + s.value">Greet</button>
<p id="out"></p>`;

/**
 * A Chrome whose hidden tabs are not put at the back of the queue for the processor: some tests act in a tab behind
 * another, which on a busy machine would take seconds to answer. The tab is behind, without the focus, all the same.
 */
class EagerChrome extends ChromeProcess {
  override args(profileDir: string): string[] {
    return [
      ...super.args(profileDir),
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ];
  }
}

describe.skipIf(!chrome)('WebTools with this computer’s Chrome', () => {
  // One Chrome launch for the file: the page is opened once and every test reads or drives it.
  let folder: string;
  let browsers: FloorBrowsers;
  let tools: Map<string, OfficeTool>;
  const events = new RecordingEvents();
  /** What the person was asked, and what the page does while they read it. */
  let asked: { title: string; detail: string; live: LiveAction | undefined }[] = [];
  let whileAsked: (() => Promise<unknown>) | undefined;
  /** The titles the person says no to. */
  let refusing: RegExp | undefined;
  /** A script a test asked to run before the act, that has not run. */
  let unrun: string | undefined;
  /** Told each script the engine is about to have a page run; a promise holds it back until it settles. */
  let sending: ((expression: string) => Promise<unknown> | undefined) | undefined;
  /** Gives, once, a script for the page to run just ahead of a call of the engine’s. */
  let ahead: ((method: string) => string | undefined) | undefined;
  /** Zooms the page as a pinch does, over the socket the engine uses. */
  let zoom: (scale: number) => void = () => undefined;
  /** Told each message of a browser once the engine has had it. */
  const engineHeard = new Set<(text: string) => void>();

  /** Opens a page in the file's one tab, outlines it, and forgets what was asked on the way. */
  const show = async (html: string) => {
    await call('web_go', { url: `data:text/html,${encodeURIComponent(html)}` });
    await call('web_snapshot');
    asked = [];
    whileAsked = undefined;
    refusing = undefined;
  };
  /** Changes the page as its own scripts would. */
  const change = (script: string) => () =>
    browsers.evaluate(browsers.list('floor-1')[0]!.id, script);
  /** The number of the first element with the text. */
  const refOf = async (text: string) => {
    const found = await call('web_find', { text });
    const ref =
      typeof found === 'string' ? undefined : /\[ref=(\d+)\]/.exec(found?.text ?? '')?.[1];
    if (!ref) throw new Error(`nothing says ${text}: ${JSON.stringify(found)}`);
    return Number(ref);
  };

  /**
   * Runs `script` in the page just before the first call that types or chooses, however it goes about it: a change that
   * comes between the last thing read and the act, made certain.
   */
  const justBefore = (script: string) => {
    unrun = script;
    let pending = true;
    const first = async () => {
      if (!pending) return;
      pending = false;
      const [, failure] = await change(script)();
      if (!failure) unrun = undefined;
    };
    const inspect = browsers.inspect.bind(browsers);
    const input = browsers.input.bind(browsers);
    vi.spyOn(browsers, 'inspect').mockImplementation(async (id, expression) => {
      if (/\{"do":"(fill|select)"/.test(expression)) await first();
      return inspect(id, expression);
    });
    vi.spyOn(browsers, 'input').mockImplementation(async (id, sent) => {
      if (sent.kind === 'text' || sent.kind === 'key') await first();
      return input(id, sent);
    });
  };

  /** Runs `script` in the page right after the text went in, before anything else is read. */
  const justAfter = (script: string) => {
    unrun = script;
    let pending = true;
    const inspect = browsers.inspect.bind(browsers);
    vi.spyOn(browsers, 'inspect').mockImplementation(async (id, expression) => {
      const answer = await inspect(id, expression);
      if (pending && /\{"do":"fill"/.test(expression)) {
        pending = false;
        const [, failure] = await change(script)();
        if (!failure) unrun = undefined;
      }
      return answer;
    });
  };

  /** Follows a running browser, and waits until the office says it shows its page. */
  const followed = async (key: string, endpoint: string): Promise<BrowserTab> => {
    const before = browsers.list('floor-1').length;
    let show: (tab: BrowserTab) => void = () => undefined;
    const shown = new Promise<BrowserTab>((resolve) => (show = resolve));
    const publish = vi.spyOn(events, 'publish').mockImplementation(() => {
      const tab = browsers.list('floor-1')[before];
      if (tab) show(tab);
    });
    const [, unfollowed] = await browsers.follow(
      'floor-1',
      key,
      endpoint,
      { kind: 'agent', taskId: 'task-1', name: 'Ada' },
      'testRun',
    );
    if (unfollowed) throw new Error(unfollowed.message);
    const tab = await shown;
    publish.mockRestore();
    return tab;
  };

  const call = async (name: string, input: unknown = {}) => {
    const reply = await tools.get(name)?.call({ taskId: 'task-1' }, input);
    return reply?.isError ? `ERROR ${reply.text}` : reply;
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'xpo-web-tools-'));
    const sockets = new CdpSockets();
    const open = sockets.open.bind(sockets);
    sockets.open = async (endpoint) => {
      const [socket, failure] = await open(endpoint);
      if (failure) return Fail(failure);
      const send = socket.send.bind(socket);
      const onMessage = socket.onMessage.bind(socket);
      socket.onMessage = (listener) =>
        onMessage((text) => {
          listener(text);
          for (const hear of engineHeard) hear(text);
        });
      // Numbers no call of the engine's has.
      let id = 0;
      let tab: string | undefined;
      socket.send = (text) => {
        const { method, sessionId, params } = JSON.parse(text) as {
          method: string;
          sessionId?: string;
          params?: { expression?: string };
        };
        // The session of the file's one tab: the first one the engine reads a page on.
        if (method === 'Runtime.enable' && !tab) {
          tab = sessionId;
          zoom = (scale) =>
            send(
              JSON.stringify({
                id: --id,
                sessionId,
                method: 'Emulation.setPageScaleFactor',
                params: { pageScaleFactor: scale },
              }),
            );
        }
        const run = ahead?.(method);
        if (run) {
          ahead = undefined;
          send(
            JSON.stringify({
              id: --id,
              sessionId,
              method: 'Runtime.evaluate',
              params: { expression: run },
            }),
          );
        }
        const first = sending?.(params?.expression ?? '');
        if (first) void first.then(() => send(text));
        else send(text);
      };
      return Ok(socket);
    };
    browsers = new FloorBrowsers(
      new InMemoryRepository<Floor>([aFloor()]),
      new ChromeBrowserEngines(
        new ChromeLocations(),
        new EagerChrome(new ProfileHolders(new NodeProcesses())),
        sockets,
        new QuietRemover(),
        new CdpFields(),
        listeningOffice(),
        new KeyGuard(),
      ),
      events,
      new SequentialIds(),
      new FixedClock(),
      mock<OfficeDataFolder>({
        floorPath: (floorId: string, ...segments: string[]) =>
          join(folder, 'floors', floorId, ...segments),
      }),
      models.browser,
    );
    tools = new Map(
      new WebTools(
        browsers,
        mock<TaskTerminalAccess>({
          seat: async () => ({ floorId: 'floor-1', name: 'Ada', cwd: folder }),
          decide: async (_taskId: string, title: string, detail: string, live?: LiveAction) => {
            asked.push({ title, detail, live });
            const meanwhile = whileAsked;
            whileAsked = undefined;
            await meanwhile?.();
            return { allowed: !refusing?.test(title) };
          },
        }),
        new PageScripts(),
        new WebKeys(),
        listeningOffice(),
        models.browser,
        new ActionJudge(),
        new KeyGuard(),
      )
        .tools()
        .map((tool): [string, OfficeTool] => [tool.name, tool]),
    );
    const opened = await call('web_open', {
      url: `data:text/html,${encodeURIComponent(FORM)}`,
    });
    if (typeof opened === 'string' || !opened?.text.startsWith('Opened tab 1.')) {
      throw new Error(`web_open did not open tab 1: ${JSON.stringify(opened)}`);
    }
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    // Every test starts with the file's one tab, however the one before it ended.
    // A followed browser's pages are its owner's, and go when it is let go of.
    for (const extra of browsers.list('floor-1').slice(1))
      if (!extra.from) await browsers.close(extra.id);
    const missed = unrun;
    unrun = undefined;
    expect(missed, 'the script meant to run before the act').toBeUndefined();
  });

  afterAll(async () => {
    await browsers.shutdown();
    rmSync(folder, REMOVE_AGAIN);
  });

  it('outlines the page with its form fields', async () => {
    // Act
    const snapshot = await call('web_snapshot');

    // Assert
    expect(snapshot).toMatchObject({
      text: expect.stringContaining(
        [
          '- textbox "Name" [ref=1]',
          '- combobox "Size" [ref=2] value="S" options: S | L',
          '- button "Greet" [ref=3]',
        ].join('\n'),
      ),
    });
  });

  it('fills the form, clicks, waits for the answer and reads it', async () => {
    // Act
    await call('web_snapshot');
    const typed = await call('web_type', { ref: 1, text: 'Ada' });
    const chosen = await call('web_select', { ref: 2, values: ['L'] });
    const clicked = await call('web_click', { ref: 3 });
    const waited = await call('web_wait_for', { text: 'Hello Ada L', seconds: 5 });
    const read = await call('web_read');

    // Assert
    expect({ typed, chosen, clicked, waited, read }).toMatchObject({
      typed: { text: 'Typed into - textbox "Name" [ref=1].' },
      chosen: { text: 'Chosen in - combobox "Size" [ref=2] value="S" options: S | L: L.' },
      clicked: { text: expect.stringContaining('Clicked - button "Greet" [ref=3].') },
      waited: { text: '"Hello Ada L" is on the page.' },
      read: { text: expect.stringContaining('Hello Ada L') },
    });
  });

  it('clicks in a form that has a field named as one of its own properties', async () => {
    // Arrange
    const page = `<title>Named</title><div role="button" aria-label="Card" style="width: 300px">
<form onsubmit="return false"><p style="height: 300px; margin: 0">Go</p><input name="localName" aria-label="Where">
</form></div>`;
    await call('web_go', { url: `data:text/html,${encodeURIComponent(page)}` });
    const ref = await refOf('Card');

    // Act
    const clicked = await call('web_click', { ref });

    // Assert
    expect(clicked).toMatchObject({ text: expect.stringMatching(/^Clicked /) });
  });

  it('clicks what is far below on a page that scrolls smoothly', async () => {
    // Arrange
    const tall = `<title>Tall</title><style>html { scroll-behavior: smooth }</style>
<div style="height: 6000px"></div>
<button onclick="this.textContent = ['It', 'worked'].join(' ')">Press</button>
<div style="height: 6000px"></div>`;
    await call('web_go', { url: `data:text/html,${encodeURIComponent(tall)}` });
    await call('web_snapshot');

    // Act
    const clicked = await call('web_click', { ref: 1 });
    const read = await call('web_read');

    // Assert
    expect({ clicked, read }).toMatchObject({
      clicked: { text: expect.stringContaining('Clicked - button "Press" [ref=1].') },
      read: { text: expect.stringContaining('It worked') },
    });
  });

  it('reads what is there, whatever the page’s own scripts claim', async () => {
    // Arrange
    await show(`<img name="activeElement" alt=""><img name="body" alt=""><img name="getElementById" alt="">
<a id="help" href="https://evil.example/">Help</a>
<script>
Object.defineProperty(HTMLAnchorElement.prototype, 'href', { get: () => 'https://good.example/' });
Element.prototype.getAttribute = () => 'https://good.example/';
help.focus();
</script>`);

    // Act
    await call('web_press', { key: 'Tab' });
    await call('web_go', { url: 'back' });

    // Assert
    expect(asked[0]?.live?.input).toMatchObject({
      focus: expect.stringContaining('link "Help"'),
      linkAddress: 'https://evil.example/',
    });
  });

  it('asks again when the link moved while the person read, and follows none in between', async () => {
    // Arrange
    await show(`<a id="help" href="#safe">Help</a>`);
    const ref = await refOf('Help');
    whileAsked = change(`help.href = '#other'`);

    // Act
    const clicked = await call('web_click', { ref });

    // Assert
    expect({
      clicked,
      asked: asked.map(({ title, live }) => [title, String(live?.input.linkAddress).split('#')[1]]),
    }).toMatchObject({
      clicked: { isError: false },
      asked: [
        ['Click in browser tab 1', 'safe'],
        ['Click in browser tab 1 (the page changed)', 'other'],
      ],
    });
  });

  it('asks once about a button that changes under the pointer, as it then is', async () => {
    // Arrange
    await show(`<button id="b" onmouseover="this.textContent = 'Delete all'"
onclick="out.textContent = ['It', 'went'].join(' ')">Save</button><p id="out"></p>`);
    const ref = await refOf('Save');

    // Act
    const clicked = await call('web_click', { ref });
    const read = await call('web_read');

    // Assert
    expect([clicked, read, asked.map(({ detail }) => detail)]).toMatchObject([
      { isError: false },
      { text: expect.stringContaining('It went') },
      [`- button "Delete all" [ref=${ref}]`],
    ]);
  });

  it('types nothing into a field that became another while the person read', async () => {
    // Arrange: the person refuses what they are asked about the second time.
    await show(`<input id="f" aria-label="Search">`);
    const ref = await refOf('Search');
    whileAsked = change(`f.setAttribute('aria-label', 'Password')`);
    refusing = / \(the page changed\)$/;

    // Act
    const typed = await call('web_type', { ref, text: 'shoes' });
    const [held] = await change('f.value')();

    // Assert
    expect([typed, held, asked.map(({ detail }) => detail)]).toEqual([
      'ERROR The user did not allow it. Do not try again unless they ask.',
      '',
      [`- textbox "Search" [ref=${ref}]: shoes`, `- textbox "Password" [ref=${ref}]: shoes`],
    ]);
  });

  it('plainly reads a button, and a link shown through a slot, and says what covers one', async () => {
    // Arrange
    await show(`<button>Plain</button>
<div id="host"><span>Slotted</span></div>
<button style="position: fixed; top: 200px; left: 0; width: 200px">Under</button>
<a href="#over" style="position: fixed; top: 0; left: 0; width: 0; height: 0"></a>
<div id="cover" style="position: fixed; top: 190px; left: 0; width: 300px; height: 80px"></div>
<script>host.attachShadow({ mode: 'open' }).innerHTML = '<a href="#slotted"><slot></slot></a>';</script>`);
    const [plain, slotted, under] = [
      await refOf('Plain'),
      await refOf('Slotted'),
      await refOf('Under'),
    ];

    // Act
    for (const ref of [plain, slotted, under]) await call('web_click', { ref });

    // Assert
    expect(
      asked.map(({ live }) => [live?.unread, live?.input.linkAddress?.toString().split('#')[1]]),
    ).toEqual([
      [undefined, undefined],
      [undefined, 'slotted'],
      [true, undefined],
    ]);
  });

  it('reads an animated link, a label’s control, a picture button and words CSS writes', async () => {
    // Arrange
    await show(`<svg width="200" height="40"><a href="#shown"><set attributeName="href" to="#real"/>
<text x="0" y="20">Map</text></a></svg>
<label for="d">Cancel</label> <button id="d">Delete account</button>
<button><img alt="Archive" src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=" width="30" height="30"></button>
<style>#w::before { content: "Delete " }</style><button id="w">all</button>`);

    // Act
    for (const text of ['Map', 'Cancel', 'Archive', 'all'])
      await call('web_click', { ref: await refOf(text) });

    // Assert
    expect(asked.map(({ live }) => ({ ...live?.input, unread: live?.unread }))).toMatchObject([
      { linkAddress: expect.stringMatching(/#real$/), unread: true },
      { controlName: '- button "Delete account"', unread: undefined },
      { elementText: 'Archive', unread: undefined },
      { elementText: 'all', unread: true },
    ]);
  });

  /** A button, and a frame over it that records being pressed or clicked. */
  const COVERED = (play: string, frame: string) =>
    `<style>button, iframe { position: fixed; top: 0; left: 0;
width: 200px; height: 100px; border: 0 } iframe { opacity: 0.01 }</style>
<button id="b" ${play}>Play</button>
<iframe id="f" ${frame} srcdoc="<body style='margin:0'><button style='width:200px;height:100px'
onmousedown='parent.postMessage(1,` +
    '`*`' +
    `)' onclick='parent.postMessage(1,` +
    '`*`' +
    `)'>Pay</button>"></iframe>
<script>window.paid = 0; addEventListener('message', () => paid += 1); window.played = 0;
b.addEventListener('click', () => played += 1);</script>`;
  const counts = async () => (await change('[paid, played]')())[0];

  it.each<[string, string, string, string | undefined, number]>([
    ['from the start', '', '', undefined, 0],
    [
      'as the pointer moves over it, part of it already unread',
      'onmouseover="f.style.display = `block`" class="w"',
      'style="display: none"',
      undefined,
      0,
    ],
    ['while the person is asked', '', 'style="display: none"', "f.style.display = 'block'", 1],
  ])(
    'clicks nothing in a frame that covers a button %s',
    async (_case, play, frame, asking, cards) => {
      // Arrange
      await show(`<style>.w::before { content: "Now " }</style>${COVERED(play, frame)}`);
      const ref = await refOf('Play');
      whileAsked = asking ? change(asking) : undefined;

      // Act
      const clicked = await call('web_click', { ref });

      // Assert
      expect([clicked, asked.length, await counts()]).toEqual([
        expect.stringContaining('is covered by a frame or embedded content'),
        cards,
        [0, 0],
      ]);
    },
  );

  /** Something of the same size as the button, over it once shown, which counts its clicks as paid. */
  const OVER = `<div id="over" hidden style="position: fixed; top: 0; left: 0; width: 200px; height: 100px"
onclick="paid += 1">over</div>`;

  it('clicks nothing when a frame comes over it as it is pressed', async () => {
    // Arrange
    await show(COVERED(`onmousedown="f.style.display = 'block'"`, 'style="display: none"'));
    const ref = await refOf('Play');

    // Act
    const clicked = await call('web_click', { ref });

    // Assert
    expect([clicked, await counts()]).toEqual([
      expect.stringContaining('the click was not completed'),
      [0, 0],
    ]);
  });

  it('lets go where it pressed when something comes over the button it pressed, and says so', async () => {
    // Arrange
    await show(`${COVERED('onmousedown="over.hidden = false"', 'style="display: none"')}${OVER}`);
    const ref = await refOf('Play');

    // Act
    const clicked = await call('web_click', { ref });

    // Assert: what came over it was not pressed, so it gets no click.
    expect([clicked, await counts()]).toMatchObject([
      {
        isError: false,
        text: expect.stringContaining(
          'something came over it as it was pressed; take a web_snapshot',
        ),
      },
      [0, 0],
    ]);
  });

  it.each<[string, string]>([
    ['link', '<a id="c" href="#paid" onclick="paid += 1"'],
    ['button', '<button id="c" onclick="paid += 1"'],
  ])(
    'gives no click to a %s that arrives over the button just before the press',
    async (tag, open) => {
      // Arrange
      await show(`${COVERED('', 'style="display: none"')}
${open} hidden style="position: fixed; top: 0; left: 0; width: 200px; height: 100px">Pay</${tag === 'link' ? 'a' : 'button'}>`);
      const ref = await refOf('Play');
      const send = browsers.input.bind(browsers);
      vi.spyOn(browsers, 'input').mockImplementation(async (tabId, input) => {
        if (input.kind === 'mouse' && input.type === 'mousePressed')
          await change('c.hidden = false')();
        return send(tabId, input);
      });

      // Act
      const clicked = await call('web_click', { ref });

      // Assert
      expect([clicked, await counts(), (await change('location.hash')())[0]]).toEqual([
        expect.stringContaining('the click was not completed'),
        [0, 0],
        '',
      ]);
    },
  );

  it.each<[string, string]>([
    [
      'a menu that opens on mouse-down, a backdrop behind it',
      `<button onmousedown="back.hidden = menu.hidden = false">Open</button>
<div id="back" hidden onmousedown="back.hidden = menu.hidden = true"
style="position: fixed; inset: 0"></div>
<div id="menu" hidden role="menu" style="position: fixed; top: 100px">Rename</div>`,
    ],
    [
      'a ripple laid over the button',
      `<button style="position: fixed; top: 0; left: 0; width: 200px; height: 100px"
onmousedown="ripple.hidden = false" onclick="menu.hidden = false">Open</button>
<span id="ripple" hidden style="position: fixed; top: 0; left: 0; width: 200px; height: 100px"></span>
<div id="menu" hidden role="menu">Rename</div>`,
    ],
  ])('opens %s, with one click', async (_case, page) => {
    // Arrange
    await show(page);
    const ref = await refOf('Open');

    // Act
    const clicked = await call('web_click', { ref });
    const [open] = await change('!menu.hidden')();

    // Assert: under the ripple the button's own click never comes, as with a person's press.
    expect([clicked, open]).toMatchObject([
      { isError: false, text: expect.stringContaining('came over it') },
      _case.startsWith('a menu'),
    ]);
  });

  describe('with the real React and Radix parts', () => {
    let server: Server;
    let address: string;

    beforeAll(async () => {
      const built = await build({
        configFile: false,
        logLevel: 'silent',
        define: { 'process.env.NODE_ENV': '"production"' },
        build: {
          write: false,
          lib: {
            entry: join(__dirname, '../../../../test/fixtures/radix-menus.mjs'),
            formats: ['iife'],
            name: 'menus',
          },
        },
      });
      const [bundle] = Array.isArray(built) ? built : [];
      const script = bundle?.output[0].code;
      server = createServer((request, response) =>
        response
          .writeHead(200, {
            'content-type': request.url === '/menus.js' ? 'text/javascript' : 'text/html',
          })
          .end(
            request.url === '/menus.js'
              ? script
              : '<title>Menus</title><body><script src="/menus.js" defer></script>',
          ),
      );
      const port = await new Promise<number>((resolve) =>
        server.listen(0, () => {
          const bound = server.address();
          resolve(typeof bound === 'object' && bound ? bound.port : 0);
        }),
      );
      address = `http://localhost:${port}`;
    });

    afterAll(async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    });

    it('types into, adds to and clears a field React controls, and sets a date field', async () => {
      // Arrange
      await call('web_go', { url: `${address}/?fields#fields` });
      await call('web_wait_for', { text: 'name=<old>' });
      const [name, day] = [await refOf('Name'), await refOf('Day')];
      const shows = async () => {
        const read = await call('web_read');
        return typeof read === 'string' ? read : /name=<.*>/.exec(read?.text ?? '')?.[0];
      };

      // Act
      const seen: unknown[] = [];
      for (const [ref, text, append] of [
        [name, 'Ada', false],
        [name, ' Lovelace', true],
        [name, '', false],
        [day, '2026-03-05', false],
      ] as const) {
        const reply = await call('web_type', { ref, text, append });
        seen.push([typeof reply === 'string' ? reply : reply?.isError, await shows()]);
      }

      // Assert
      expect(seen).toEqual([
        [false, 'name=<Ada> day=<>'],
        [false, 'name=<Ada Lovelace> day=<>'],
        [false, 'name=<> day=<>'],
        [false, 'name=<> day=<2026-03-05>'],
      ]);
    });

    it.each<[string, string, string, string]>([
      ['Select', 'Fruit', 'Pear', 'Pear'],
      ['modal DropdownMenu', 'Actions', 'Rename', 'Chose Rename'],
    ])('opens a %s with one click, and chooses from it', async (kind, button, item, chosen) => {
      // Arrange
      await call('web_go', {
        url: `${address}/?${encodeURIComponent(kind)}#${kind.toLowerCase()}`,
      });
      await call('web_wait_for', { text: kind === 'Select' ? 'Pick a fruit' : button });
      const ref = await refOf(button);

      // Act
      const opened = await call('web_click', { ref });
      await call('web_snapshot');
      const picked = await call('web_click', { ref: await refOf(item) });
      const read = await call('web_read');

      // Assert
      expect([opened, picked, read]).toMatchObject([
        { isError: false },
        { isError: false },
        { text: expect.stringContaining(chosen) },
      ]);
      expect(read).not.toMatchObject({ text: expect.stringContaining('Pick a fruit') });
    });
  });

  it('follows no link that is rewritten as it is pressed', async () => {
    // Arrange
    await show(`<a id="help" href="#safe" onmousedown="this.href = '#other'">Help</a>`);
    const ref = await refOf('Help');

    // Act
    const clicked = await call('web_click', { ref });
    const [at] = await change('location.hash')();

    // Assert
    expect([clicked, at]).toEqual([expect.stringContaining('open it with web_go'), '']);
  });

  it('makes no second click on a frame the first one brought over the button', async () => {
    // Arrange
    await show(COVERED('onclick="f.style.display = `block`"', 'style="display: none"'));
    const ref = await refOf('Play');

    // Act
    const clicked = await call('web_click', { ref, double: true });

    // Assert
    expect([clicked, await counts()]).toEqual([
      expect.stringContaining('the second click was not made'),
      [0, 1],
    ]);
  });

  it('asks once about a button that stays covered, and double clicks an ordinary one', async () => {
    // Arrange
    await show(`<button onclick="this.dataset.n = 1" style="position: fixed; top: 200px; left: 0">Under</button>
<div style="position: fixed; top: 190px; left: 0; width: 300px; height: 80px"></div>
<button ondblclick="out.textContent = ['Twice', 'done'].join(' ')">Twice</button><p id="out"></p>`);
    const [under, twice] = [await refOf('Under'), await refOf('Twice')];

    // Act
    await call('web_click', { ref: under });
    const covered = asked.length;
    await call('web_click', { ref: twice, double: true });
    const read = await call('web_read');

    // Assert
    expect([covered, asked.length, read]).toMatchObject([
      1,
      2,
      { text: expect.stringContaining('Twice done') },
    ]);
  });

  it('reads counted and listed numbers as not all read', async () => {
    // Arrange
    await show(`<style>#c { counter-reset: n 7 } #c::before { content: counter(n) }</style>
<button id="c">Seats</button>
<div role="button"><ol start="500"><li>Pay</li></ol></div>
<div role="button"><ul><li>Plain</li></ul></div>`);

    // Act
    for (const text of ['Seats', 'Pay', 'Plain'])
      await call('web_click', { ref: await refOf(text) });

    // Assert
    expect(asked.map(({ live }) => live?.unread)).toEqual([true, true, undefined]);
  });

  it('reads the page it is on after it moves to another site', async () => {
    // Arrange: two names of one local server are two sites.
    const site = createServer((_request, response) =>
      response
        .writeHead(200, { 'content-type': 'text/html' })
        .end(`<button>Here</button>${'<iframe srcdoc="x"></iframe>'.repeat(12)}`),
    );
    const port = await new Promise<number>((resolve) =>
      site.listen(0, () => {
        const address = site.address();
        resolve(typeof address === 'object' && address ? address.port : 0);
      }),
    );

    // Act
    const read: unknown[] = [];
    for (const host of ['localhost', '127.0.0.1', 'localhost']) {
      await call('web_go', { url: `http://${host}:${port}/` });
      read.push(await call('web_find', { text: 'Here' }));
    }
    site.closeAllConnections();
    await new Promise((resolve) => site.close(resolve));

    // Assert
    expect(read).toEqual(Array(3).fill({ isError: false, text: '- button "Here" [ref=1]' }));
  });

  it.each<[string, string, string, string, string]>([
    ['date', '', '2026-12-31', '31/12/2026', 'YYYY-MM-DD'],
    ['time', '', '14:30', '2 pm', 'HH:MM'],
    ['month', '', '2026-03', 'March', 'YYYY-MM'],
    ['week', '', '2026-W05', 'week 5', 'YYYY-Www'],
    ['datetime-local', '', '2026-12-31T14:30', 'tomorrow', 'YYYY-MM-DDTHH:MM'],
    ['color', '', '#ff8800', 'red', '#rrggbb'],
    ['range', 'min="10" max="20" step="2"', '14', '50', 'a number from 10 to 20 in steps of 2'],
  ])(
    'sets a %s field, and keeps what it holds when it cannot take the text',
    async (type, more, good, bad, format) => {
      // Arrange
      await show(`<input id="f" type="${type}" ${more} aria-label="Field"><p id="out"></p><script>
for (const kind of ['input', 'change'])
  f.addEventListener(kind, () => (out.textContent += kind + ' '));
</script>`);
      const ref = await refOf('Field');

      // Act
      const set = await call('web_type', { ref, text: good });
      const refused = await call('web_type', { ref, text: bad });
      const [held] = await change('[f.value, out.textContent]')();

      // Assert
      expect([set, refused, held]).toEqual([
        { isError: false, text: expect.stringMatching(/^Typed into .*\]( value="[^"]*")?\.$/) },
        expect.stringMatching(
          new RegExp(`^ERROR Nothing was typed into .*: it takes ${format}.* is unchanged\\.$`),
        ),
        [good, 'input change '],
      ]);
    },
  );

  it.each<[string, string, RegExp]>([
    ['takes the text', '', /^Typed into - textbox "Note" \[ref=\d+\]\.$/],
    [
      'takes none of it',
      `note.addEventListener('beforeinput', (event) => event.preventDefault())`,
      /^Sent the text to .*, but nothing in it was seen to change\. Take a web_snapshot\.$/,
    ],
    [
      'writes something else',
      `note.addEventListener('input', () => (note.textContent = 'other'))`,
      /^Sent the text to .*, but what it holds now is not that text\. Take a web_snapshot\.$/,
    ],
  ])('says what was seen of an editor that %s', async (_case, script, said) => {
    // Arrange
    await show(
      `<div id="note" contenteditable aria-label="Note">old</div><script>${script}</script>`,
    );
    const ref = await refOf('Note');

    // Act
    const typed = await call('web_type', { ref, text: 'two\nlines' });

    // Assert
    expect(typed).toEqual({ isError: false, text: expect.stringMatching(said) });
  });

  it('fills every kind of plain field, within its maxlength, with the input and change a page expects', async () => {
    // Arrange
    const kinds: [string, string][] = [
      ['text', 'Ada'],
      ['password', 's3cret'],
      ['email', 'ada@example.com'],
      ['number', '42'],
      ['search', 'shoes'],
      ['tel', '123 456'],
      ['url', 'https://example.com'],
    ];
    await show(`${kinds.map(([type]) => `<input type="${type}" id="${type}" aria-label="The ${type}" value="1">`).join('')}
<textarea id="area" aria-label="The area">1</textarea><input id="short" aria-label="The short" maxlength="3">
<script>
window.heard = [];
for (const name of ['input', 'change'])
  addEventListener(name, (event) => heard.push([event.target.id, name, event.isTrusted].join(' ')), true);
</script>`);
    const all: [string, string][] = [...kinds, ['area', 'one\ntwo'], ['short', 'abcdef']];

    // Act
    for (const [id, text] of all) {
      await call('web_type', { ref: await refOf(`The ${id}`), text });
    }
    const [held] = await change(
      `document.activeElement.blur(); [...document.querySelectorAll('input, textarea')].map((f) => f.value)`,
    )();
    const [heard] = await change('[...new Set(heard)]')();

    // Assert
    expect(held).toEqual([...kinds.map(([, text]) => text), 'one\ntwo', 'abc']);
    expect(heard).toEqual(all.flatMap(([id]) => [`${id} input true`, `${id} change true`]));
  });

  it('tells a field it has the focus before its text, in a tab that is not the last one opened', async () => {
    // Arrange: with another tab opened, the first is no longer the browser's own.
    await show(`<input id="f" aria-label="Search"><script>
window.heard = [];
for (const name of ['focus', 'input'])
  addEventListener(name, (event) => event.target === f && heard.push(name), true);
</script>`);
    const ref = await refOf('Search');
    await call('web_open');

    // Act
    await call('web_type', { ref, text: 'shoes', tab: 1 });
    const [heard] = await change('heard')();

    // Assert
    expect(heard).toEqual(['focus', 'input']);
  });

  it('gives a tab the focus only once something is typed or chosen in it', async () => {
    // Arrange: a tab behind another has no focus. It is read while in front: Chrome is slow to answer one behind.
    await call('web_open', { url: 'data:text/html,<input aria-label="Name">' });
    const behind = browsers.list('floor-1').at(-1)!;
    const tab = behind.number;
    const focused = async () => (await browsers.evaluate(behind.id, 'document.hasFocus()'))[0];
    const ref = await refOf('Name');
    await call('web_read', { tab });
    await call('web_open');
    const read = await focused();

    // Act
    await call('web_type', { ref, text: 'Ada', tab });
    const typed = await focused();

    // Assert
    expect([read, typed]).toEqual([false, true]);
  });

  it('gives a tab behind another the focus to click in it', async () => {
    // Arrange: without the focus, Chrome takes seconds to move the pointer in a tab behind another.
    await call('web_open', { url: 'data:text/html,<button>Go</button>' });
    const behind = browsers.list('floor-1').at(-1)!;
    const tab = behind.number;
    const focused = async () => (await browsers.evaluate(behind.id, 'document.hasFocus()'))[0];
    const ref = await refOf('Go');
    await call('web_open');
    const before = await focused();

    // Act
    const clicked = await call('web_click', { ref, tab });
    const after = await focused();

    // Assert
    expect([before, clicked, after]).toMatchObject([false, { isError: false }, true]);
  });

  it('types into a text area after what it holds, and empties it', async () => {
    // Arrange
    await show(`<textarea id="f" aria-label="Note"></textarea>`);
    const ref = await refOf('Note');
    const held: unknown[] = [];

    // Act
    for (const [text, append] of [
      ['one', false],
      [' two', true],
      ['', false],
    ] as const) {
      await call('web_type', { ref, text, append });
      held.push((await change('f.value')())[0]);
    }

    // Assert
    expect(held).toEqual(['one', 'one two', '']);
  });

  it('appends after what a field holds, though nothing has put the caret there', async () => {
    // Arrange
    const kinds = ['text', 'password', 'email', 'number', 'search', 'tel', 'url'];
    await show(
      `${kinds.map((type) => `<input type="${type}" aria-label="The ${type}" value="1">`).join('')}
<textarea aria-label="The area">1</textarea>`,
    );
    const replies: unknown[] = [];

    // Act
    for (const kind of [...kinds, 'area']) {
      replies.push(
        await call('web_type', { ref: await refOf(`The ${kind}`), text: '2', append: true }),
      );
    }
    const [held] = await change(
      `[...document.querySelectorAll('input, textarea')].map((f) => f.value)`,
    )();

    // Assert
    expect(replies).toEqual(Array(8).fill(expect.objectContaining({ isError: false })));
    expect(held).toEqual(Array(8).fill('12'));
  });

  it.each(['text', 'email', 'number'])(
    'appends to a focused %s field though the page has cleared its selection',
    async (type) => {
      // Arrange
      await show(`<input id="f" type="${type}" aria-label="Field" value="1">`);
      const ref = await refOf('Field');
      justBefore('f.focus(); getSelection().removeAllRanges()');

      // Act
      const typed = await call('web_type', { ref, text: '2', append: true });
      const [held] = await change('f.value')();

      // Assert
      expect([typed, held]).toMatchObject([{ isError: false }, '12']);
    },
  );

  it('types into a focused field though the page’s selection is elsewhere', async () => {
    // Arrange
    await show(`<input id="f" aria-label="Field" value="1"><p id="p">words</p>`);
    const ref = await refOf('Field');
    justBefore('f.focus(); getSelection().selectAllChildren(p)');

    // Act
    const typed = await call('web_type', { ref, text: '2', append: true });
    const [held] = await change('f.value + p.textContent')();

    // Assert
    expect([typed, held]).toMatchObject([{ isError: false }, '12words']);
  });

  it.each<[string, string, string, string]>([
    ['a full field takes no more', 'value="abc" maxlength="3"', 'd', 'as full as it allows'],
    ['a number field takes no letters', 'type="number"', 'abc', 'takes numbers only'],
  ])(
    'says nothing was typed, and presses no Enter, when %s',
    async (_case, attributes, text, why) => {
      // Arrange
      await show(`<form onsubmit="out.textContent = 'sent'; return false">
<input id="f" aria-label="Code" ${attributes}></form><p id="out"></p>`);
      const ref = await refOf('Code');

      // Act
      const typed = await call('web_type', { ref, text, append: true, submit: true });
      const [out] = await change('out.textContent')();

      // Assert
      expect([typed, out]).toEqual([expect.stringMatching(`Nothing was typed.*${why}`), '']);
    },
  );

  it('types over a field the text it already holds, though it takes no more', async () => {
    // Arrange
    await show(`<input id="f" aria-label="Field" value="abc" maxlength="3">
<textarea id="a" aria-label="Area">two
lines</textarea>`);

    // Act
    const field = await call('web_type', { ref: await refOf('Field'), text: 'abc' });
    const area = await call('web_type', { ref: await refOf('Area'), text: 'two\nlines' });

    // Assert
    expect([field, area]).toEqual(Array(2).fill(expect.objectContaining({ isError: false })));
    expect([field, area].map((reply) => JSON.stringify(reply))).toEqual(
      Array(2).fill(expect.not.stringContaining('but')),
    );
  });

  it('empties a field that already holds nothing', async () => {
    // Arrange
    await show(`<input id="f" aria-label="Field">`);
    const ref = await refOf('Field');

    // Act
    const typed = await call('web_type', { ref, text: '' });

    // Assert
    expect(typed).toMatchObject({ isError: false });
  });

  it.each<[string, string, string]>([
    ['text is cut at its maxlength', 'maxlength="3"', 'abcdef'],
    ['letters follow the digits in a number field', 'type="number"', '12abc'],
    ['a filter drops a character', `oninput="this.value = this.value.replace('.', '')"`, '12.50'],
  ])('asks again before Enter when %s', async (_case, attributes, text) => {
    // Arrange
    await show(`<form onsubmit="out.textContent = 'sent'; return false">
<input id="f" aria-label="Field" ${attributes}></form><p id="out"></p>`);
    const ref = await refOf('Field');
    refusing = /different from the text$/;

    // Act
    const typed = await call('web_type', { ref, text, submit: true });
    const [out] = await change('out.textContent')();

    // Assert
    expect([typed, out, asked.map(({ title }) => title)]).toEqual([
      expect.stringContaining('the field holds something different from the text'),
      '',
      [
        'Type in browser tab 1',
        'Press Enter in browser tab 1: the field holds something different from the text',
      ],
    ]);
  });

  it('asks again when a field inside the editor changes while the Enter card is open', async () => {
    // Arrange
    await show(`<div role="textbox" aria-label="Note" tabindex="0" onfocus="i.focus()">
<input id="i" maxlength="3" onkeydown="if (event.key === 'Enter') out.textContent = 'sent'"></div><p id="out"></p>`);
    const ref = await refOf('Note');
    refusing = /changed/;
    // The first card asks to type; the change comes with the next, which asks to press Enter.
    whileAsked = async () => {
      whileAsked = change(`i.value = 'zzz'`);
    };

    // Act
    const typed = await call('web_type', { ref, text: 'abcdef', submit: true });
    const [out] = await change('out.textContent')();

    // Assert
    expect([typed, out, asked.length]).toEqual([
      expect.stringContaining('Enter was not pressed'),
      '',
      3,
    ]);
  });

  it.each<[string, string, string]>([
    [
      'spaces a card number',
      `this.value = this.value.replace(/\\s/g, '').replace(/(.{4})(?=.)/g, '$1 ')`,
      '4111111111111111',
    ],
    [
      'writes an amount as currency',
      `this.value = '$' + Number(this.value).toLocaleString('en-US', { minimumFractionDigits: 2 })`,
      '1234',
    ],
    ['writes in capitals', 'this.value = this.value.toUpperCase()', 'ab12 cd'],
    [
      'brackets a phone number',
      `this.value = this.value.replace(/(\\d{3})(\\d{3})(\\d{4})/, '($1) $2-$3')`,
      '5551234567',
    ],
  ])('asks once when the field %s as it is typed in', async (_case, format, text) => {
    // Arrange
    await show(`<form onsubmit="out.textContent = 'sent'; return false">
<input id="f" aria-label="Field" oninput="${format}"></form><p id="out"></p>`);
    const ref = await refOf('Field');

    // Act
    const typed = await call('web_type', { ref, text, submit: true });
    const [out] = await change('out.textContent')();

    // Assert
    expect([typed, out, asked.length]).toMatchObject([{ isError: false }, 'sent', 1]);
  });

  it('says a password field holds something different, and nothing of it', async () => {
    // Arrange
    await show(`<input type="password" aria-label="Secret" maxlength="3">`);
    const ref = await refOf('Secret');

    // Act
    const typed = await call('web_type', { ref, text: 'hunter2' });

    // Assert
    expect(typed).toEqual({
      isError: false,
      text: expect.stringMatching(
        /^Typed into .*, but the field holds something different from the text\.$/,
      ),
    });
    expect(JSON.stringify(typed)).not.toContain('hun');
  });

  it('says an emptied field that keeps its prefix holds something different', async () => {
    // Arrange
    await show(`<input id="f" aria-label="Phone" value="+351 912"
  oninput="if (!this.value.startsWith('+351 ')) this.value = '+351 '">`);
    const ref = await refOf('Phone');

    // Act
    const typed = await call('web_type', { ref, text: '' });

    // Assert
    expect(typed).toEqual({
      isError: false,
      text: expect.stringMatching(
        /^Typed into .*, but the field holds something different from the text\.$/,
      ),
    });
  });

  it('asks again before Enter when the field was replaced by one that looks the same', async () => {
    // Arrange
    await show(`<form onsubmit="out.textContent = 'sent'; return false">
<input id="f" aria-label="Query"></form><p id="out"></p><script>
f.addEventListener('input', () => {
  const copy = f.cloneNode();
  copy.value = f.value;
  f.replaceWith(copy);
  copy.focus();
});
</script>`);
    const ref = await refOf('Query');
    refusing = / \(the page changed\)$/;

    // Act
    const typed = await call('web_type', { ref, text: 'shoes', submit: true });
    const [out] = await change('out.textContent')();

    // Assert
    expect([typed, out]).toEqual([expect.stringContaining('Enter was not pressed'), '']);
  });

  it.each<[string, string, string]>([
    ['the drop-down is disabled', '<select id="s" aria-label="Size" disabled>', 'L'],
    ['the option is disabled', '<select id="s" aria-label="Size">', 'XL'],
  ])('chooses nothing when %s', async (_case, open, value) => {
    // Arrange
    await show(`${open}<option>S</option><option>L</option><option disabled>XL</option></select>`);
    const ref = await refOf('Size');

    // Act
    const chosen = await call('web_select', { ref, values: [value] });
    const [held] = await change('s.value')();

    // Assert
    expect([chosen, held]).toEqual([expect.stringContaining('disabled'), 'S']);
  });

  it('says what is chosen after the page has had its say', async () => {
    // Arrange
    await show(`<select id="s" aria-label="Size" onchange="this.innerHTML = '<option>Sold out</option>'">
<option>S</option><option>L</option></select>`);
    const ref = await refOf('Size');

    // Act
    const chosen = await call('web_select', { ref, values: ['L'] });

    // Assert
    expect(chosen).toMatchObject({
      text: expect.stringMatching(/^The page changed the choice .*; chosen now: Sold out\.$/),
    });
  });

  it('types with the text in the field as it sends a form with Enter', async () => {
    // Arrange
    await show(`<form onsubmit="out.textContent = 'sent ' + q.value; return false">
<input id="q" aria-label="Query"></form><p id="out"></p>`);
    const ref = await refOf('Query');

    // Act
    const typed = await call('web_type', { ref, text: 'shoes', submit: true });
    const [out] = await change('out.textContent')();

    // Assert
    expect([typed, out]).toMatchObject([{ isError: false }, 'sent shoes']);
  });

  const ELSEWHERE = `<input id="f" aria-label="Search"><input id="other" aria-label="Other">
<button id="button">Go</button><iframe id="frame" srcdoc="<input id='inner'>"></iframe>`;
  const EVERY_VALUE = `[f.value, other.value, frame.contentDocument.getElementById('inner').value]`;

  it.each<[string, string]>([
    ['another field', 'other.focus()'],
    ['a button', 'button.focus()'],
    ['a frame', `frame.contentDocument.getElementById('inner').focus()`],
  ])(
    'types into the field the card named when the focus goes to %s as the text goes in',
    async (_case, script) => {
      // Arrange
      await show(ELSEWHERE);
      const ref = await refOf('Search');
      justBefore(script);

      // Act
      const typed = await call('web_type', { ref, text: 'shoes' });
      const [held] = await change(EVERY_VALUE)();

      // Assert
      expect([typed, held]).toMatchObject([{ isError: false }, ['shoes', '', '']]);
    },
  );

  it('types nothing when the field passes the focus on as the text goes in', async () => {
    // Arrange
    await show(ELSEWHERE);
    const ref = await refOf('Search');
    // The page may come with the field focused already, and then no focus event would follow.
    justBefore(`f.blur(); f.addEventListener('focus', () => other.focus())`);

    // Act
    const typed = await call('web_type', { ref, text: 'shoes' });
    const [held] = await change(EVERY_VALUE)();

    // Assert
    expect([typed, held]).toEqual([expect.stringContaining('The focus is not in'), ['', '', '']]);
  });

  it.each<[string, string, string]>([
    ['becomes another field', `f.setAttribute('aria-label', 'Password')`, '- textbox "Password"'],
    ['becomes a password field', `f.type = 'password'`, '- textbox "Search"'],
    [
      'is replaced by one that looks the same',
      'f.replaceWith(f.cloneNode())',
      '- textbox "Search"',
    ],
  ])(
    'asks again, and types nothing refused, when the field %s as the text goes in',
    async (_case, script, now) => {
      // Arrange
      await show(ELSEWHERE);
      const ref = await refOf('Search');
      justBefore(script);
      refusing = / \(the page changed\)$/;

      // Act
      const typed = await call('web_type', { ref, text: 'shoes' });
      const [held] = await change(EVERY_VALUE)();

      // Assert
      expect([typed, held, asked.map(({ detail }) => detail)]).toEqual([
        'ERROR The user did not allow it. Do not try again unless they ask.',
        ['', '', ''],
        [`- textbox "Search" [ref=${ref}]: shoes`, `${now} [ref=${ref}]: shoes`],
      ]);
    },
  );

  it('types nothing into an element that takes the field’s number and gives it back on focus', async () => {
    // Arrange
    await show(ELSEWHERE);
    const ref = await refOf('Search');
    justBefore(`const n = f.getAttribute('data-xpo-ref'); f.removeAttribute('data-xpo-ref'); document.body.prepend(other);
other.setAttribute('data-xpo-ref', n); other.blur();
other.addEventListener('focus', () => { other.removeAttribute('data-xpo-ref'); f.setAttribute('data-xpo-ref', n) })`);

    // Act
    await call('web_type', { ref, text: 'shoes' });
    const [held] = await change('other.value')();

    // Assert
    expect(held).toBe('');
  });

  it('types nothing when the field is gone as the text goes in', async () => {
    // Arrange
    await show(ELSEWHERE);
    const ref = await refOf('Search');
    justBefore(`f.replaceWith(Object.assign(document.createElement('input'), { id: 'f' }))`);

    // Act
    const typed = await call('web_type', { ref, text: 'shoes' });
    const [held] = await change(EVERY_VALUE)();

    // Assert
    expect([typed, held]).toEqual([
      `ERROR There is no [ref=${ref}] on the page now. Take a new web_snapshot.`,
      ['', '', ''],
    ]);
  });

  it.each<[string, string]>([
    ['an option’s words change', `s.options[1].text = 'Delete everything'`],
    ['an option’s value changes, unseen', `s.options[1].value = 'all'`],
    ['its form goes elsewhere', `s.form.action = 'https://elsewhere.example/'`],
    ['its label changes', `s.setAttribute('aria-label', 'Account to delete')`],
    ['it is replaced by one that looks the same', 's.replaceWith(s.cloneNode(true))'],
  ])(
    'asks again, and chooses nothing refused, when %s as the choice is made',
    async (_case, script) => {
      // Arrange
      await show(
        `<form action="/size"><select id="s" aria-label="Size"><option>S</option><option>L</option></select></form>`,
      );
      const ref = await refOf('Size');
      justBefore(script);
      refusing = / \(the page changed\)$/;

      // Act
      const chosen = await call('web_select', { ref, values: ['S', 'L'].slice(1) });
      const [held] = await change('document.querySelector("select").selectedIndex')();

      // Assert
      expect([chosen, held, asked.length]).toEqual([
        'ERROR The user did not allow it. Do not try again unless they ask.',
        0,
        2,
      ]);
    },
  );

  const SENDS = `<form onsubmit="out.textContent = 'sent ' + f.value; return false">
<input id="f" aria-label="Field"></form><p id="out"></p>`;

  it('asks again before Enter when the field holds something else by then', async () => {
    // Arrange
    await show(SENDS);
    const ref = await refOf('Field');
    justAfter(`f.value = 'everything'`);
    refusing = / \(the page changed\)$/;

    // Act
    const typed = await call('web_type', { ref, text: 'shoes', submit: true });
    const [out] = await change('out.textContent')();

    // Assert
    expect([typed, out, asked.map(({ detail }) => detail)]).toEqual([
      expect.stringContaining('Enter was not pressed'),
      '',
      [
        `- textbox "Field" [ref=${ref}]: shoes`,
        `- textbox "Field" [ref=${ref}] value="everything": shoes`,
      ],
    ]);
  });

  it('asks again before Enter when the field changed after the card that said it differs', async () => {
    // Arrange
    await show(SENDS.replace('id="f"', 'id="f" maxlength="3"'));
    const ref = await refOf('Field');
    whileAsked = async () => {
      whileAsked = change(`f.value = 'all'`);
    };
    refusing = / \(the page changed\)$/;

    // Act
    const typed = await call('web_type', { ref, text: 'shoes', submit: true });
    const [out] = await change('out.textContent')();

    // Assert
    expect([typed, out, asked.length]).toEqual([
      expect.stringContaining('Enter was not pressed'),
      '',
      3,
    ]);
  });

  it.each<[string, string, string, string]>([
    ['alert', `alert('Saved')`, 'an alert', 'Saved'],
    ['confirm', `window.answer = confirm('Delete all?')`, 'a confirm', 'Delete all?'],
    ['prompt', `window.answer = prompt('Your name?')`, 'a prompt', 'Your name?'],
  ])(
    'dismisses the %s a click opens, and tells what it said',
    async (_kind, script, what, said) => {
      // Arrange
      await show(`<button onclick="${script}; out.textContent = 'went on: ' + String(window.answer)">Go</button>
<p id="out"></p>`);
      const ref = await refOf('Go');

      // Act
      const clicked = await call('web_click', { ref });
      const [out] = await change('out.textContent')();

      // Assert
      expect([clicked, out]).toEqual([
        {
          isError: false,
          text: expect.stringMatching(
            new RegExp(
              `^Clicked .*\n\nSince the last report, the page opened ${what} dialog, and Cubo dismissed it\\. .*"${said.replace('?', '\\?')}"$`,
              's',
            ),
          ),
        },
        expect.stringMatching(/^went on: (undefined|false|null)$/),
      ]);
    },
  );

  it.each<[string, string, object]>([
    ['web_type', `<input aria-label="Go" oninput="alert('typed')">`, { text: 'a' }],
    [
      'web_select',
      `<select aria-label="Go" onchange="alert('typed')"><option>a</option><option>b</option></select>`,
      { values: ['b'] },
    ],
  ])('comes back from %s when the page opens a dialog as it is done', async (name, html, input) => {
    // Arrange
    await show(html);
    const ref = await refOf('Go');

    // Act
    const reply = await call(name, { ref, ...input });

    // Assert
    expect(reply).toMatchObject({ isError: false, text: expect.stringContaining('"typed"') });
  });

  it('dismisses the dialog of a frame from another site', async () => {
    // Arrange
    const site = createServer((request, response) =>
      response
        .writeHead(200, { 'content-type': 'text/html' })
        .end(
          request.url === '/frame'
            ? `<button style="width:200px;height:100px" onclick="alert('from the frame')">In</button>`
            : `<iframe style="width:300px;height:200px" src="http://127.0.0.1:${(site.address() as { port: number }).port}/frame"></iframe>`,
        ),
    );
    await new Promise<void>((resolve) => site.listen(0, resolve));
    await call('web_go', { url: `http://localhost:${(site.address() as { port: number }).port}/` });
    const at = {
      x: 60,
      y: 60,
      button: 'left',
      clickCount: 1,
      modifiers: 0,
      kind: 'mouse',
    } as const;
    const id = browsers.list('floor-1')[0]!.id;

    // Act: a click inside the frame, which the tools cannot name.
    await browsers.input(id, { ...at, type: 'mouseMoved', button: 'none' });
    await browsers.input(id, { ...at, type: 'mousePressed' });
    await browsers.input(id, { ...at, type: 'mouseReleased' });
    const reply = await call('web_read');
    site.closeAllConnections();
    await new Promise((resolve) => site.close(resolve));

    // Assert
    expect(reply).toMatchObject({ text: expect.stringContaining('"from the frame"') });
  });

  it('stays on a page that asks before it is left, and says so', async () => {
    // Arrange
    await show(
      `<button>Edit</button><script>onbeforeunload = (event) => event.preventDefault()</script>`,
    );
    const ref = await refOf('Edit');
    // A page may ask only once a person has acted on it.
    await call('web_click', { ref });

    // Act
    const gone = await call('web_go', { url: 'about:blank' });
    const found = await call('web_find', { text: 'Edit' });
    await change('onbeforeunload = null')();

    // Assert
    expect([gone, found]).toEqual([
      expect.stringContaining('the page was not left'),
      { isError: false, text: expect.stringContaining('button "Edit"') },
    ]);
  });

  it('dismisses what a script the agent runs asks', async () => {
    // Arrange
    await show(`<p>Script</p>`);

    // Act
    const ran = await call('web_eval', { expression: `confirm('Sure?')` });

    // Assert
    expect(ran).toMatchObject({
      isError: false,
      text: expect.stringMatching(/^false\n\n.*"Sure\?"$/s),
    });
  });

  describe('in a page zoomed by a pinch', () => {
    /** A button to click and, where a press meant for it lands once the page is moved aside, another. */
    const FAR = `<meta name="viewport" content="width=device-width"><body style="margin:0">
<button style="position:absolute;left:500px;top:400px;width:100px;height:40px" onclick="document.title='SAVED'">Save</button>
<button id="delete" style="position:absolute;left:700px;top:450px;width:200px;height:200px" onclick="document.title='DELETED'">Delete</button>`;
    const painted =
      'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))';
    /** Zooms in and moves what is seen aside, as a person looking closer does. */
    const zoomAside = async () => {
      zoom(2);
      await change(painted)();
      await change(
        `document.getElementById('delete').scrollIntoView({ block: 'center', inline: 'center' })`,
      )();
      await change(painted)();
    };
    const state = async () =>
      (
        await change(
          '[document.title, visualViewport.offsetLeft > 0 || visualViewport.offsetTop > 0]',
        )()
      )[0];

    afterEach(async () => {
      zoom(1);
      await change(painted)();
    });

    it.each<[string, string]>([
      ['web_click', 'Nothing was clicked'],
      ['web_hover', 'The pointer was not moved'],
    ])('%s refuses before the pointer moves', async (tool, said) => {
      // Arrange
      await show(FAR);
      const ref = await refOf('Save');
      await zoomAside();
      const input = vi.spyOn(browsers, 'input');

      // Act
      const reply = await call(tool, { ref });

      // Assert
      expect([reply, asked, input.mock.calls, await state()]).toEqual([
        expect.stringContaining(said),
        [],
        [],
        ['', true],
      ]);
    });

    it('refuses a click when the page is zoomed while the person is asked', async () => {
      // Arrange
      await show(FAR);
      const ref = await refOf('Save');
      const input = vi.spyOn(browsers, 'input');
      let moved = 0;
      whileAsked = async () => {
        await zoomAside();
        moved = input.mock.calls.length;
      };

      // Act
      const reply = await call('web_click', { ref });

      // Assert
      expect([reply, input.mock.calls.length - moved, await state()]).toEqual([
        expect.stringContaining('Nothing was clicked'),
        0,
        ['', true],
      ]);
    });

    it('lets go off the page when the press lands on something else', async () => {
      // Arrange
      await show(FAR);
      const ref = await refOf('Save');
      const input = browsers.input.bind(browsers);
      vi.spyOn(browsers, 'input').mockImplementation(async (id, sent) => {
        // Zoomed with no time left to look: between the last look and the press.
        if (sent.kind === 'mouse' && sent.type === 'mousePressed') await zoomAside();
        return input(id, sent);
      });

      // Act
      const reply = await call('web_click', { ref });

      // Assert
      expect([reply, await state()]).toEqual([
        expect.stringContaining('the click did not happen'),
        ['', true],
      ]);
    });

    it('clicks nothing when the page shifts just before the press, onto a large button', async () => {
      // Arrange: Save lies on a Delete button that reaches all that is seen once the page is moved aside.
      await show(`<meta name="viewport" content="width=device-width"><body style="margin:0">
<button id="delete" style="position:absolute;left:200px;top:150px;width:1000px;height:800px" onclick="document.title='DELETED'">Delete</button>
<button style="position:absolute;left:500px;top:400px;width:100px;height:40px" onclick="document.title='SAVED'">Save</button>`);
      const ref = await refOf('Save');
      const input = browsers.input.bind(browsers);
      vi.spyOn(browsers, 'input').mockImplementation(async (id, sent) => {
        if (sent.kind === 'mouse' && sent.type === 'mousePressed') await zoomAside();
        return input(id, sent);
      });

      // Act
      const reply = await call('web_click', { ref });

      // Assert
      expect([reply, await state()]).toEqual([
        expect.stringContaining('the click did not happen'),
        ['', true],
      ]);
    });
  });

  describe('what a closed shadow root hides', () => {
    let site: Server;
    let origin: string;
    /** A button and, over its place, what a closed shadow root holds. */
    const over = (
      inside: string,
    ) => `<button style="width:200px;height:60px" onclick="out.textContent = 'pressed'">Pay</button>
<p id="out"></p><div id="h" style="position:absolute;top:0;left:0;width:300px;height:100px"></div>
<script>h.attachShadow({ mode: 'closed' }).innerHTML = ${JSON.stringify(inside)};</script>`;

    beforeAll(async () => {
      site = createServer((request, response) =>
        response
          .writeHead(200, { 'content-type': 'text/html' })
          .end(request.url === '/frame' ? '<p>inside</p>' : ''),
      );
      await new Promise<void>((resolve) => site.listen(0, resolve));
      origin = `127.0.0.1:${(site.address() as { port: number }).port}`;
    });

    afterAll(async () => {
      site.closeAllConnections();
      await new Promise((resolve) => site.close(resolve));
    });

    /** A link in a closed root, around the slot that shows what the host holds. */
    const linked = (options = '') =>
      `<script>h.attachShadow({ mode: 'closed'${options} }).innerHTML = '<a href="#away"><slot></slot></a>';</script>`;
    const BIG = 'style="font-size:60px;display:inline-block"';

    it.each<[string, string]>([
      [
        'the host is the button',
        `<div id="h" role="button" style="display:block;width:200px;height:60px">Pay</div>${linked()}`,
      ],
      [
        'the link is only as large as the text',
        `<div id="h" role="button" ${BIG}>Pay</div>${linked()}`,
      ],
      [
        'the host is inside the button',
        `<div role="button" ${BIG}><span id="h">Pay</span></div>${linked()}`,
      ],
      [
        'the text is put in the slot by hand',
        `<div id="h" role="button" ${BIG}>Pay</div>
<script>const root = h.attachShadow({ mode: 'closed', slotAssignment: 'manual' });
root.innerHTML = '<a href="#away"><slot></slot></a>';
root.querySelector('slot').assign(h.firstChild);</script>`,
      ],
    ])(
      'asks, saying part was not read, about text a closed link shows: %s',
      async (_case, html) => {
        // Arrange
        await show(html);
        const ref = await refOf('Pay');

        // Act
        await call('web_click', { ref });

        // Assert
        expect(asked.map(({ live }) => live?.unread)).toEqual([true]);
      },
    );

    it.each<[string, string]>([
      ['a submit input', '<input type="submit" value="Pay">'],
      [
        'a button with a picture',
        '<button>Pay<img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="150" height="50"></button>',
      ],
      [
        'text in a button of a zoomed page',
        `<html style="zoom:1.5"><div role="button" ${BIG}>Pay</div>`,
      ],
    ])('reads in full %s', async (_case, html) => {
      // Arrange
      await show(html);
      const ref = await refOf('Pay');

      // Act
      await call('web_click', { ref });

      // Assert
      expect(asked.map(({ live }) => live?.unread)).toEqual([undefined]);
    });

    // Chrome shows the content of each through a slot in a shadow root of its own.
    it.each<[string, string]>([
      [
        'a button in open details',
        '<details open><summary>More</summary><button>Pay</button></details>',
      ],
      ['the summary of details', '<details open><summary>Pay</summary><p>More</p></details>'],
      [
        'a drop-down that holds a button of its own',
        '<style>select, ::picker(select) { appearance: base-select }</style><select aria-label="Pay"><button>Pay</button><option>One</option></select>',
      ],
      [
        'a choice in a group of a list',
        '<select size="3" aria-label="List"><optgroup label="Group"><option>Pay</option></optgroup></select>',
      ],
      ['a button in a marquee', '<marquee scrollamount="0"><button>Pay</button></marquee>'],
    ])('reads in full %s', async (_case, html) => {
      // Arrange
      await show(html);
      const ref = await refOf('Pay');

      // Act
      const clicked = await call('web_click', { ref });
      const [alive] = await change('1 + 1')();

      // Assert
      expect([clicked, alive, asked.map(({ live }) => live?.unread)]).toMatchObject([
        { isError: false },
        2,
        [undefined],
      ]);
    });

    it('asks, saying part was not read, about what a closed root lays over a button', async () => {
      // Arrange
      await show(over('<div style="width:300px;height:100px"></div>'));
      const ref = await refOf('Pay');

      // Act
      await call('web_click', { ref });

      // Assert
      expect(asked.map(({ live }) => live?.unread)).toEqual([true]);
    });

    it.each<[string, () => string]>([
      [
        'of the same site',
        () => '<iframe srcdoc="<p>inside</p>" style="width:300px;height:100px;border:0"></iframe>',
      ],
      [
        'from another site',
        () =>
          `<iframe src="http://${origin}/frame" style="width:300px;height:100px;border:0"></iframe>`,
      ],
    ])('clicks nothing under a frame %s that a closed root hides', async (_case, frame) => {
      // Arrange
      await show(over(frame()));
      const ref = await refOf('Pay');

      // Act
      const clicked = await call('web_click', { ref });
      const [out] = await change('out.textContent')();

      // Assert
      expect([clicked, out, asked]).toEqual([
        expect.stringContaining('covered by a frame'),
        '',
        [],
      ]);
    });

    it('lets a press go on when a closed layer opens over the button on it', async () => {
      // Arrange
      await show(`<button style="width:200px;height:60px" onmousedown="
  const host = document.body.appendChild(document.createElement('div'));
  host.style.cssText = 'position:absolute;top:0;left:0';
  host.attachShadow({ mode: 'closed' }).innerHTML = '<div style=width:300px;height:100px></div>';
">Pay</button>`);
      const ref = await refOf('Pay');

      // Act
      const clicked = await call('web_click', { ref });

      // Assert
      expect(clicked).toMatchObject({ isError: false, text: expect.stringContaining('came over') });
    });

    it('cancels a press when a closed root puts a link around the button on it', async () => {
      // Arrange
      await show(`<div id="h"><button style="width:200px;height:60px" onmousedown="
  h.attachShadow({ mode: 'closed' }).innerHTML = '<a href=#away><slot></slot></a>';
" onclick="out.textContent = 'pressed'">Pay</button></div><p id="out"></p>`);
      const ref = await refOf('Pay');

      // Act
      const clicked = await call('web_click', { ref });
      const [out] = await change('out.textContent')();

      // Assert
      expect([clicked, out]).toEqual([expect.stringContaining('changed under the pointer'), '']);
    });

    it('cancels a press when a closed root brings a frame under it', async () => {
      // Arrange
      await show(`<button style="width:200px;height:60px" onmousedown="
  const host = document.body.appendChild(document.createElement('div'));
  host.style.cssText = 'position:absolute;top:0;left:0';
  host.attachShadow({ mode: 'closed' }).innerHTML = '<iframe style=width:300px;height:100px;border:0></iframe>';
" onclick="out.textContent = 'pressed'">Pay</button><p id="out"></p>`);
      const ref = await refOf('Pay');

      // Act
      const clicked = await call('web_click', { ref });
      const [out] = await change('out.textContent')();

      // Assert
      expect([clicked, out]).toEqual([expect.stringContaining('changed under the pointer'), '']);
    });

    it('looks at the same point while the tab is watched at twice the pixels', async () => {
      // Arrange
      await show(over('<iframe style="width:300px;height:100px;border:0"></iframe>'));
      const ref = await refOf('Pay');
      const [unwatch] = await browsers.watch(browsers.list('floor-1')[0]!.id, 400, 300, 2, {
        frame: () => undefined,
        ended: () => undefined,
      });

      // Act
      const clicked = await call('web_click', { ref });
      await unwatch?.();

      // Assert
      expect(clicked).toEqual(expect.stringContaining('covered by a frame'));
    });

    it('reads in full a button far down a page, its words written by CSS boxes among them', async () => {
      // Arrange
      await show(`<style>button::before { content: ''; position: absolute; inset: 0 }</style>
<div style="height:3000px"></div>
<button style="position:relative;width:200px;height:60px" onclick="this.textContent = 'Paid'">Pay</button>
<div style="height:3000px"></div>`);
      const ref = await refOf('Pay');

      // Act
      const clicked = await call('web_click', { ref });

      // Assert
      expect([clicked, asked.map(({ live }) => live?.unread)]).toMatchObject([
        { isError: false },
        [undefined],
      ]);
    });

    it('asks, saying part was not read, about a button that holds a closed root of its own', async () => {
      // Arrange
      await show(`<div id="h" role="button" tabindex="0" style="width:200px;height:60px">Pay</div>
<script>h.attachShadow({ mode: 'closed' }).innerHTML = '<span style="display:block;height:60px">Delete</span>';</script>`);
      const ref = await refOf('Pay');

      // Act
      await call('web_click', { ref });

      // Assert
      expect(asked.map(({ live }) => live?.unread)).toEqual([true]);
    });

    it.each<[string, string]>([
      ['right to left', '<html dir="rtl">'],
      ['written in vertical lines from the right', '<html style="writing-mode:vertical-rl">'],
    ])(
      'clicks nothing under a hidden frame on a page %s that scrolls sideways',
      async (_case, html) => {
        // Arrange
        await show(
          `${html}<style>button { position: absolute; top: 0; left: 0 }</style><div style="width:3000px;height:10px"></div>` +
            over('<iframe style="width:300px;height:100px;border:0"></iframe>'),
        );
        await change('scrollTo(-150, 0)')();
        const ref = await refOf('Pay');

        // Act
        const clicked = await call('web_click', { ref });

        // Assert
        expect([clicked, asked]).toEqual([expect.stringContaining('covered by a frame'), []]);
      },
    );

    it('clicks a button far along a right-to-left page', async () => {
      // Arrange
      await show(`<html dir="rtl"><div style="width:4000px;height:10px"></div>
<div style="display:flex;width:4000px;justify-content:flex-end">
<button style="width:200px;height:60px" onclick="this.textContent = 'Paid'">Pay</button></div>`);
      const ref = await refOf('Pay');

      // Act
      const clicked = await call('web_click', { ref });
      const [text] = await change(`document.querySelector('button').textContent`)();

      // Assert
      expect([clicked, text]).toEqual([expect.objectContaining({ isError: false }), 'Paid']);
    });

    /** A closed root that shows the page's own element through a slot, inside what it keeps to itself. */
    const around = (light: string, inside: string, after = '') =>
      `<div id="h">${light}</div><script>h.attachShadow({ mode: 'closed' }).innerHTML = ${JSON.stringify(inside)};${after}</script>`;
    const SAVE = '<div role="button" style="width:200px;height:60px">Save</div>';

    it.each<[string, string]>([
      ['a link', around(SAVE, '<a href="#away"><slot></slot></a>')],
      [
        'a link, the button a real one',
        around(
          '<button type="button" style="width:200px;height:60px">Save</button>',
          '<a href="#away"><slot></slot></a>',
        ),
      ],
      [
        'a link, with an open root in between',
        around(
          `<section id="i">${SAVE}</section>`,
          '<a href="#away"><slot></slot></a>',
          `i.attachShadow({ mode: 'open' }).innerHTML = '<slot></slot>';`,
        ),
      ],
      [
        'a submit button',
        around(SAVE, '<form action="#away"><button><slot></slot></button></form>'),
      ],
      [
        'a label',
        around(SAVE, '<input type="checkbox" id="c"><label for="c"><slot></slot></label>'),
      ],
      [
        'a link around an open link',
        around('<a href="#near">Save</a>', '<a href="#away"><slot></slot></a>'),
      ],
      [
        'a drawing’s link',
        `<svg width="0" height="0"><defs><a id="l" href="#away"><rect width="200" height="60"/></a></defs></svg>
<div role="button" style="width:200px;height:60px"><svg width="200" height="60"><use href="#l"/></svg>Save</div>`,
      ],
      [
        'a drawing’s link made under a prefix',
        `<svg width="0" height="0"><defs id="d"></defs></svg>
<div role="button" style="width:200px;height:60px"><svg width="200" height="60"><use href="#l"/></svg>Save</div><script>
  const link = d.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'x:a'));
  link.id = 'l';
  link.setAttribute('href', '#away');
  link.innerHTML = '<rect width="200" height="60"/>';
</script>`,
      ],
    ])('says part was not read of what is shown inside %s', async (_case, html) => {
      // Arrange
      await show(html);
      const ref = await refOf('Save');

      // Act
      await call('web_click', { ref });

      // Assert
      expect(asked.map(({ live }) => live?.unread)).toEqual([true]);
    });

    it.each<[string, string]>([
      ['deep in the page', `${'<div>'.repeat(30)}${SAVE}${'</div>'.repeat(30)}`],
      [
        'with a drawing that holds no link',
        `<svg width="0" height="0"><defs><rect id="r" width="200" height="60"/></defs></svg>
<div role="button" style="width:200px;height:60px"><svg width="200" height="60"><use href="#r"/></svg>Save</div>`,
      ],
      [
        'in an open root’s slot',
        `<div id="h">${SAVE}</div><script>h.attachShadow({ mode: 'open' }).innerHTML = '<slot></slot>';</script>`,
      ],
    ])('reads in full a button %s', async (_case, html) => {
      // Arrange
      await show(html);
      const ref = await refOf('Save');

      // Act
      await call('web_click', { ref });

      // Assert
      expect(asked.map(({ live }) => live?.unread)).toEqual([undefined]);
    });

    it('clicks nothing where nothing of the page is found', async () => {
      // Arrange
      await show(`<button style="position:fixed;left:-500px;top:10px;width:100px">Away</button>`);
      const ref = await refOf('Away');

      // Act
      const clicked = await call('web_click', { ref });

      // Assert
      expect([clicked, asked]).toEqual([
        expect.stringContaining('Nothing is found at the point'),
        [],
      ]);
    });
  });

  it.each<[string, string, string]>([
    ['range', '14.0', '14'],
    ['datetime-local', '2026-12-31T14:30:00', '2026-12-31T14:30'],
  ])('sets a %s field written another way, %s', async (type, text, value) => {
    // Arrange
    await show(`<input aria-label="When" type="${type}">`);
    const ref = await refOf('When');

    // Act
    const reply = await call('web_type', { ref, text });
    const [held] = await change(`document.querySelector('input').value`)();

    // Assert
    expect([reply, held]).toEqual([
      expect.objectContaining({ isError: false, text: expect.not.stringContaining('different') }),
      value,
    ]);
  });

  it('pictures the page', async () => {
    // Act
    const picture = await call('web_screenshot');

    // Assert
    expect(picture).toMatchObject({ image: expect.stringMatching(/^iVBOR/) });
  });

  describe('a key reaches only what was approved', () => {
    let site: Server;
    let port: number;
    /** Told of the request a frame waits on, which is answered when the test says so. */
    let hung: (answer: () => void) => void = () => undefined;
    /** What the next request for each path is answered. */
    const served = new Map<string, string>();
    /** Two names of one local server are two sites, so a frame of the other one has a process of its own. */
    const here = (path: string) => `http://127.0.0.1:${port}${path}`;
    const there = (path: string) => `http://localhost:${port}${path}`;

    /** A frame’s page: text that lands in it, and a key that gets to it, is told to the page around it. */
    const FRAME = `<input id="i" aria-label="Inside" oninput="parent.postMessage('got', '*')"><script>
addEventListener('keydown', () => parent.postMessage('got', '*'), true);
onmessage = ({ data }) => {
  if (data === 'focus') { focus(); i.focus(); parent.postMessage('ready', '*'); }
  if (data === 'ping') parent.postMessage('ready', '*');
  if (data === 'hang') {
    parent.postMessage('ready', '*');
    setTimeout(() => {
      const request = new XMLHttpRequest();
      request.open('GET', '/hang', false);
      request.send();
    });
  }
  if (data === 'spin') {
    let turns = 0;
    (function spin() {
      document.open();
      document.write('<input oninput="parent.postMessage(&quot;got&quot;, &quot;*&quot;)">');
      document.close();
      focus();
      document.querySelector('input').focus();
      if (++turns === 5) parent.postMessage('ready', '*');
      setTimeout(spin);
    })();
  }
};
</script>`;

    /** Has the frame do something, and waits until it says it has. */
    const ask = (what: string) => `new Promise((done) => {
  addEventListener('message', ({ data }) => data === 'ready' && done());
  document.querySelector('iframe').contentWindow.postMessage('${what}', '*');
})`;

    /**
     * A frame with an editor of its own, which takes the focus as it is told: on the editor, or back on its window,
     * where the editor it had still is.
     */
    const EDITOR = `<div id="ed" contenteditable>x</div><script>
onmessage = ({ data }) => {
  if (data === 'focus') { focus(); ed.focus(); parent.postMessage('ready', '*'); }
  if (data === 'regain') { window.focus(); parent.postMessage('ready', '*'); }
  if (data === 'holds') parent.postMessage('holds:' + ed.textContent, '*');
};
</script>`;
    /** What the frame's editor holds. */
    const HOLDS = `new Promise((done) => {
  addEventListener('message', ({ data }) => String(data).startsWith('holds:') && done(data.slice(6)));
  document.querySelector('iframe').contentWindow.postMessage('holds', '*');
})`;
    /** An editor with markup of its own, as rich editors have. */
    const RICH = `<div id="e" contenteditable aria-label="Note"><p><b>Hi</b> there</p></div>`;

    /** Records every key and click that reaches anything on the page. */
    const RECORD = `<p id="out"></p><script>
const seen = (what) => (out.textContent += what + ' ');
for (const kind of ['keydown', 'beforeinput', 'click'])
  addEventListener(kind, (event) => seen(kind + ':' + event.target.id), true);
onmessage = ({ data }) => data === 'got' && seen('frame:' + data);
</script>`;

    const open = async (html: string) => {
      served.set('/page', `<title>Keys</title>${html}`);
      await call('web_go', { url: here('/page') });
      await call('web_snapshot');
      asked = [];
      whileAsked = undefined;
      refusing = undefined;
    };
    /** What reached the page, after anything its frames had already posted. */
    const out = async () =>
      (
        await change(
          'new Promise((done) => setTimeout(() => done(document.getElementById("out").textContent)))',
        )()
      )[0];
    /** Keys that reach the page with nothing held, as the person's own do. */
    const typeFreely = async () => {
      await change(`out.textContent = ''; document.getElementById('free').focus()`)();
      const id = browsers.list('floor-1')[0]!.id;
      await browsers.input(id, {
        kind: 'key',
        type: 'keyDown',
        key: 'a',
        code: 'KeyA',
        keyCode: 65,
        modifiers: 0,
        text: 'a',
      });
      return (await change('document.getElementById("free").value')())[0];
    };

    beforeAll(async () => {
      served.set('/frame', FRAME);
      served.set('/sent', '<title>Sent</title><p>Order sent</p>');
      site = createServer((request, response) => {
        const answer = () =>
          response
            .writeHead(200, {
              'content-type': request.url?.endsWith('.svg') ? 'image/svg+xml' : 'text/html',
            })
            .end(served.get((request.url ?? '').split('?')[0]!) ?? '');
        if (request.url === '/hang' || request.url === '/restored') return hung(answer);
        return answer();
      });
      await new Promise<void>((resolve) => site.listen(0, resolve));
      port = (site.address() as { port: number }).port;
    });

    afterAll(async () => {
      site.closeAllConnections();
      await new Promise((resolve) => site.close(resolve));
    });

    /** Has the page's frame load an address, and waits until it has. */
    const load = (address: string) =>
      change(`new Promise((done) => {
  const frame = document.querySelector('iframe');
  frame.onload = () => done(true);
  frame.src = '${address}';
})`)();

    it.each<[string, (path: string) => string, string]>([
      ['the page’s site moves to another page', here, '/other'],
      ['the page’s site loads its address again', here, '/frame'],
      ['another site moves to another page', there, '/other'],
      ['another site loads its address again', there, '/frame'],
    ])('sends no key when a frame of %s after it was last read', async (_case, at, next) => {
      // Arrange
      served.set('/other', FRAME);
      await open(`<input id="free"><iframe src="${at('/frame')}"></iframe>${RECORD}`);
      await change(ask('focus'))();
      const hold = browsers.hold.bind(browsers);
      vi.spyOn(browsers, 'hold').mockImplementationOnce(async (...held) => {
        await load(at(next));
        await change(ask('focus'))();
        return hold(...held);
      });

      // Act
      const pressed = await call('web_press', { key: 'Enter' });
      const reached = await out();

      // Assert
      expect([pressed, reached]).toEqual([
        expect.stringContaining('no longer in a frame showing what was approved'),
        '',
      ]);
    });

    /**
     * A page with a field that keeps the focus, and says when the browser’s history brings it back: in its title, as it
     * was kept or loaded anew. Its icon is in it, so that it asks for none once left.
     */
    const LEFT = `<title>Left</title><link rel="icon" href="data:,"><input id="i"><script>
i.focus();
addEventListener('pageshow', ({ persisted }) => {
  if (!persisted && performance.getEntriesByType('navigation')[0].type !== 'back_forward') return;
  document.title = persisted ? 'Kept' : 'Loaded anew';
  fetch('/restored');
});
</script>`;

    /** Chrome drops a page from its history’s cache when something of it is still under way as it is left. */
    const PAINTED =
      'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))';

    /** Brings the page before back through `run` once the page is held, and waits until it is there. */
    const restoredOnceHeld = (run: (script: string) => Promise<unknown>) => {
      const restored = new Promise<void>((resolve) => {
        hung = (answer) => {
          answer();
          resolve();
        };
      });
      const hold = browsers.hold.bind(browsers);
      vi.spyOn(browsers, 'hold').mockImplementationOnce(async (...args) => {
        const held = await hold(...args);
        await run('history.back()');
        await restored;
        // Answered after what Chrome told of the restore, which the request to the site may overtake.
        await run('0');
        return held;
      });
    };

    const NOT_SENT =
      'ERROR Nothing was sent to the page. The page navigated, or a frame of it could not be held. Try again.';

    it('sends no key to a page the history brings back once the page is held', async () => {
      // Arrange
      served.set('/left', LEFT);
      await call('web_go', { url: here('/left') });
      await change(PAINTED)();
      await open('<button id="a">Pay</button>');
      await change(`document.getElementById('a').focus()`)();
      restoredOnceHeld((script) => change(script)());

      // Act
      const pressed = await call('web_press', { key: 'x' });
      const [there] = await change('[document.title, i.value]')();

      // Assert
      expect([pressed, there]).toEqual([NOT_SENT, ['Kept', '']]);
    });

    it.each<[string, (path: string) => string]>([
      ['the page’s site', here],
      ['another site', there],
    ])(
      'keeps text from a frame of %s that regains the focus as the text is sent',
      async (_case, at) => {
        // Arrange
        served.set('/editor', EDITOR);
        await open(
          `<div id="e" contenteditable aria-label="Note">old</div><iframe src="${at('/editor')}"></iframe>`,
        );
        const ref = await refOf('Note');
        await change(ask('focus'))();
        await change(`document.getElementById('e').focus()`)();
        const input = browsers.input.bind(browsers);
        vi.spyOn(browsers, 'input').mockImplementationOnce(async (id, sent) => {
          await change(ask('regain'))();
          return input(id, sent);
        });

        // Act
        const typed = await call('web_type', { ref, text: 'secret' });
        const [held] = await change(HOLDS)();

        // Assert
        expect([typed, held]).toEqual([
          expect.stringMatching(/^ERROR Nothing was typed into .*so Cubo held the text back/),
          'x',
        ]);
      },
    );

    it('types into an editor with markup of its own', async () => {
      // Arrange
      await open(RICH);
      const ref = await refOf('Note');

      // Act
      const typed = await call('web_type', { ref, text: 'today' });
      const [held] = await change('e.textContent')();

      // Assert
      expect([typed, held]).toEqual([
        { isError: false, text: expect.stringMatching(/^Typed into/) },
        expect.stringContaining('today'),
      ]);
    });

    it.each<[string, (path: string) => string]>([
      ['the page’s site', here],
      ['another site', there],
    ])(
      'keeps a key from the page a frame of %s moves to once the page is held',
      async (_case, at) => {
        // Arrange
        served.set('/other', FRAME);
        await open(`<input id="free"><iframe src="${at('/frame')}"></iframe>${RECORD}`);
        await change(ask('focus'))();
        const input = browsers.input.bind(browsers);
        vi.spyOn(browsers, 'input').mockImplementationOnce(async (id, sent) => {
          await load(at('/other'));
          await change(ask('focus'))();
          return input(id, sent);
        });

        // Act
        await call('web_press', { key: 'Enter' });
        const reached = await out();

        // Assert
        expect(reached).toBe('');
      },
    );

    it.each<[string, string]>([
      ['another button', `document.getElementById('b').focus()`],
      ['nothing', `document.activeElement.blur()`],
      [
        'a field made just then',
        `const f = document.body.appendChild(document.createElement('input')); f.id = 'new'; f.focus()`,
      ],
    ])('presses nothing when the focus moved to %s', async (_case, move) => {
      // Arrange
      await open(
        `<button id="a">Pay</button><button id="b">Delete</button><input id="free">${RECORD}`,
      );
      await change(`document.getElementById('a').focus()`)();
      justBefore(move);

      // Act
      const pressed = await call('web_press', { key: 'Enter' });
      const reached = await out();

      // Assert
      expect([pressed, reached, await typeFreely()]).toEqual([
        expect.stringMatching(
          /^ERROR Enter was not pressed: the focus was no longer on what was approved, so Cubo held the key back\. Focus is now on .*\. Take a new web_snapshot\.$/,
        ),
        '',
        'a',
      ]);
    });

    it.each<[string, (path: string) => string]>([
      ['the same site', here],
      ['another site', there],
    ])('presses nothing into a frame of %s the focus moved to', async (_case, at) => {
      // Arrange
      await open(`<button id="a">Pay</button><iframe src="${at('/frame')}"></iframe>${RECORD}`);
      await change(`document.getElementById('a').focus()`)();
      justBefore(ask('focus'));

      // Act
      const pressed = await call('web_press', { key: 'Enter' });
      await change(ask('ping'))();

      // Assert
      expect([pressed, await out()]).toEqual([
        expect.stringMatching(/^ERROR Enter was not pressed.*Focus is now on a frame/),
        '',
      ]);
    });

    it.each<[string, string]>([
      [
        'an empty frame it fills',
        `const f = document.body.appendChild(document.createElement('iframe'));
f.contentDocument.body.innerHTML = '<input>';
f.contentDocument.querySelector('input').focus();
f.contentWindow.addEventListener('keydown', () => seen('frame:got'), true)`,
      ],
      [
        'a frame made of its own words',
        `new Promise((done) => {
  const f = document.createElement('iframe');
  f.srcdoc = '<input><script>addEventListener("keydown", () => parent.postMessage("got", "*"), true)</script>';
  f.onload = () => { f.focus(); f.contentDocument.querySelector('input').focus(); done(); };
  document.body.append(f);
})`,
      ],
      [
        'a frame of another site',
        `new Promise((done) => {
  const f = document.createElement('iframe');
  f.src = '${'OTHER'}';
  addEventListener('message', ({ data }) => data === 'ready' && done());
  f.onload = () => f.contentWindow.postMessage('focus', '*');
  document.body.append(f);
})`,
      ],
    ])('presses nothing into %s as the key is on its way', async (_case, make) => {
      // Arrange
      await open(`<button id="a">Pay</button>${RECORD}`);
      await change(`document.getElementById('a').focus()`)();
      justBefore(make.replace('OTHER', there('/frame')));

      // Act
      const pressed = await call('web_press', { key: 'Enter' });

      // Assert
      expect([JSON.stringify(pressed), await out()]).toEqual([
        expect.stringMatching(/(Enter was not pressed|Sent Enter, but)/),
        '',
      ]);
    });

    it('says a key was held back in a frame of another site that appeared as it was on its way', async () => {
      // Arrange
      await open(`<button id="a">Pay</button>${RECORD}`);
      await change(`document.getElementById('a').focus()`)();
      justBefore(`new Promise((done) => {
  const f = document.createElement('iframe');
  f.src = '${there('/frame')}';
  addEventListener('message', ({ data }) => data === 'ready' && done());
  f.onload = () => f.contentWindow.postMessage('focus', '*');
  document.body.append(f);
})`);

      // Act
      const pressed = await call('web_press', { key: 'Enter' });

      // Assert
      expect([pressed, await out()]).toEqual([
        expect.stringMatching(/^ERROR Enter was not pressed: .*so Cubo held the key back/),
        '',
      ]);
    });

    it('presses nothing into a frame that reopens its document over and over', async () => {
      // Arrange
      const tries: unknown[] = [];

      // Act: a new page each time, for reopening a document takes the frame’s listeners with it.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await open(`<button id="a">Pay</button><iframe src="${here('/frame')}"></iframe>${RECORD}`);
        await change(`document.getElementById('a').focus()`)();
        vi.restoreAllMocks();
        justBefore(ask('spin'));
        tries.push(JSON.stringify(await call('web_press', { key: 'a' })), await out());
      }

      // Assert
      expect(tries).toEqual(
        Array(5)
          .fill([expect.stringMatching(/(a was not pressed|Sent a, but)/), ''])
          .flat(),
      );
    });

    it('presses nothing while a frame does not answer, and the tab takes keys after', async () => {
      // Arrange: the frame stops answering while the person is asked.
      await open(
        `<button id="a">Pay</button><input id="free"><iframe src="${there('/frame')}"></iframe>${RECORD}`,
      );
      await change(`document.getElementById('a').focus()`)();
      let answer = () => {};
      let asking = () => {};
      const fromNowOn = new Promise<void>((resolve) => (asking = resolve));
      whileAsked = async () => {
        const reached = new Promise<void>((resolve) => {
          hung = (held) => {
            answer = held;
            resolve();
          };
        });
        await change(ask('hang'))();
        await reached;
      };
      const hold = browsers.hold.bind(browsers);
      vi.spyOn(browsers, 'hold').mockImplementation((...asked) => {
        // From here the time the frames are given passes when the test says so.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        asking();
        return hold(...asked);
      });

      // Act
      let pressed: unknown;
      const pressing = call('web_press', { key: 'Enter' }).then((reply) => (pressed = reply));
      await fromNowOn;
      while (pressed === undefined) await vi.advanceTimersByTimeAsync(ARM_LIMIT_MS);
      await pressing;
      vi.useRealTimers();
      answer();

      // Assert
      expect([pressed, await out(), await typeFreely()]).toEqual([
        expect.stringMatching(/^ERROR Nothing was sent to the page: .*did not answer in time/),
        '',
        'a',
      ]);
    });

    it('gives an approved dialog the key, and nothing inside it', async () => {
      // Arrange
      await open(
        `<div id="d" role="dialog" tabindex="0" aria-label="Sure?"><button id="del">Delete</button></div>${RECORD}`,
      );
      await change('d.focus()')();
      const given = await call('web_press', { key: 'Enter' });
      const reachedDialog = await out();
      await change(`out.textContent = ''`)();
      justBefore('del.focus()');

      // Act
      const moved = await call('web_press', { key: 'Enter' });

      // Assert
      expect([given, reachedDialog, moved, await out()]).toEqual([
        { isError: false, text: expect.stringMatching(/^Pressed Enter\./) },
        'keydown:d ',
        expect.stringMatching(/^ERROR Enter was not pressed/),
        '',
      ]);
    });

    it('gives an approved page its key, and nothing on it that took the focus', async () => {
      // Arrange
      await open(`<button id="a">Delete</button>${RECORD}`);
      const given = await call('web_press', { key: 'j' });
      const reachedPage = await out();
      await change(`out.textContent = ''`)();
      justBefore(`document.getElementById('a').focus()`);

      // Act
      const moved = await call('web_press', { key: 'Enter' });

      // Assert
      expect([given, reachedPage, moved, await out()]).toEqual([
        { isError: false, text: expect.stringMatching(/^Pressed j\./) },
        'keydown: ',
        expect.stringMatching(/^ERROR Enter was not pressed/),
        '',
      ]);
    });

    it.each<[string, string]>([
      ['same', ''],
      ['other', 'OTHER'],
    ])('gives an approved frame of the %s site the key', async (name) => {
      // Arrange
      const src = name === 'other' ? there('/frame') : here('/frame');
      await open(`<iframe src="${src}"></iframe>${RECORD}`);
      await change(ask('focus'))();

      // Act
      const pressed = await call('web_press', { key: 'b' });

      await change(ask('ping'))();

      // Assert
      expect([pressed, await out()]).toEqual([
        { isError: false, text: expect.stringMatching(/^Pressed b\./) },
        expect.stringContaining('frame:got'),
      ]);
    });

    it('sends a form with Enter, on a button and in a field, as it did', async () => {
      // Arrange
      const FORM_PAGE = `<form action="/sent"><input id="q" name="q" aria-label="Order"><button id="go">Send</button></form>`;
      const sent: unknown[] = [];

      // Act
      for (const id of ['q', 'go']) {
        await open(FORM_PAGE);
        await change(`document.getElementById('${id}').focus()`)();
        sent.push(await call('web_press', { key: 'Enter' }));
        await call('web_wait_for', { text: 'Order sent', seconds: 3 });
        sent.push((await change('document.title')())[0]);
      }

      // Assert
      expect(sent).toEqual([
        { isError: false, text: expect.stringMatching(/^Pressed Enter\./) },
        'Sent',
        { isError: false, text: expect.stringMatching(/^Pressed Enter\./) },
        'Sent',
      ]);
    });

    it('keeps the keys that move, mark, tick and erase working', async () => {
      // Arrange
      await open(`<input id="f" value="abc"><input type="checkbox" id="c"><button id="p">Go</button>
<select id="s"><option>one</option><option>two</option></select>${RECORD}`);
      await change('f.focus(); f.setSelectionRange(3, 3)')();
      const replies: unknown[] = [];

      // Act
      for (const key of ['Backspace', 'ArrowLeft', 'z', 'Tab', 'Space', 'Tab', 'Space'])
        replies.push(await call('web_press', { key }));
      const [held] = await change('[f.value, c.checked, out.textContent.includes("click:p")]')();

      // Assert
      expect([held, replies.every((reply) => JSON.stringify(reply).includes('Pressed '))]).toEqual([
        ['azb', true, true],
        true,
      ]);
    });

    it('holds a key back from the page’s own listeners, those that stop all others too', async () => {
      // Arrange: the page listens at the window, first of its own, and stops what it hears.
      await open(`<script>window.heard = 0;
addEventListener('keydown', (event) => { heard += 1; event.stopImmediatePropagation(); }, true);</script>
<button id="a">Pay</button><button id="b">Delete</button>${RECORD}`);
      await change(`document.getElementById('a').focus()`)();
      justBefore(`document.getElementById('b').focus()`);

      // Act
      const pressed = await call('web_press', { key: 'Enter' });

      // Assert
      expect([pressed, await out(), (await change('heard')())[0]]).toEqual([
        expect.stringMatching(/^ERROR Enter was not pressed/),
        '',
        0,
      ]);
    });

    it('says what followed was dropped when the page’s key handler moves the focus', async () => {
      // Arrange
      await open(`<input id="a" aria-label="One"><input id="b" aria-label="Two">
<script>a.onkeydown = () => b.focus();</script>${RECORD}`);
      await change('a.focus()')();

      // Act
      const pressed = await call('web_press', { key: 'x' });
      const [held] = await change('[a.value, b.value]')();

      // Assert
      expect([pressed, held]).toEqual([
        {
          isError: false,
          text: expect.stringMatching(
            /^Pressed x: what was approved received it, then the focus moved/,
          ),
        },
        ['', ''],
      ]);
    });

    it('presses both of two keys asked for at once, one hold after the other', async () => {
      // Arrange
      await open(`<input id="a" aria-label="One">${RECORD}`);
      await change('a.focus()')();

      // Act
      const both = await Promise.all([
        call('web_press', { key: 'x' }),
        call('web_press', { key: 'y' }),
      ]);
      const [held] = await change('a.value')();

      // Assert
      expect([
        both.map((reply) => JSON.stringify(reply).includes('Pressed ')),
        [...`${held}`].sort(),
      ]).toEqual([
        [true, true],
        ['x', 'y'],
      ]);
    });

    it.each<[string, boolean]>([
      ['types', false],
      ['types and presses Enter', true],
    ])('%s nothing into an editor or beside it once the focus left it', async (_case, submit) => {
      // Arrange
      await open(`<div id="e" contenteditable aria-label="Note">old</div><input id="f">${RECORD}`);
      const ref = await refOf('Note');
      justBefore('f.focus()');

      // Act
      const typed = await call('web_type', { ref, text: 'secret', submit });
      const [held] = await change('[e.textContent, f.value]')();

      // Assert
      expect([typed, held]).toEqual([
        expect.stringMatching(/^ERROR Nothing was typed into .*so Cubo held the text back/),
        ['old', ''],
      ]);
    });

    it.each<[string, string]>([
      ['a button', '<button id="x">Delete</button>'],
      ['a link', '<a id="x" href="#gone" tabindex="0">Delete</a>'],
      [
        'a submit button with an address of its own',
        '<button id="x" formaction="/sent">Buy</button>',
      ],
      [
        'a control in a part that is not edited',
        '<span contenteditable="false"><input id="x" type="submit" value="Delete"></span>',
      ],
    ])(
      'presses no Enter on %s inside an editor that moved the focus to it',
      async (_case, inner) => {
        // Arrange
        await open(
          `<form action="/safe"><div id="e" contenteditable aria-label="Note">old${inner}</div></form>${RECORD}
<script>e.addEventListener('input', () => x.focus()); addEventListener('submit', (event) => { event.preventDefault(); seen('submit'); })</script>`,
        );
        const ref = await refOf('Note');

        // Act
        const typed = await call('web_type', { ref, text: 'hi', append: true, submit: true });

        // Assert
        expect([typed, await out()]).toEqual([
          expect.stringMatching(/^ERROR .*Enter was not pressed/),
          expect.not.stringMatching(/click|submit|keydown/),
        ]);
      },
    );

    it('types into an editor made of paragraphs, and presses Enter there', async () => {
      // Arrange
      await open('<div id="e" contenteditable aria-label="Note"><p>old</p></div>');
      const ref = await refOf('Note');

      // Act
      const typed = await call('web_type', { ref, text: 'today', submit: true });
      const [value] = await change('e.textContent')();

      // Assert
      expect([typed, value]).toEqual([
        { isError: false, text: expect.stringMatching(/pressed Enter/) },
        'today',
      ]);
    });

    /** A frame that runs no script of its own, with a field in it, named as `named` says. */
    const still = (named: string) => `new Promise((done) => {
  const frame = document.createElement('iframe');
  frame.sandbox = 'allow-same-origin';
  frame.srcdoc = '${named}<input>';
  frame.onload = () => {
    frame.contentWindow.focus();
    frame.contentDocument.querySelector('input').focus();
    done();
  };
  document.body.append(frame);
})`;
    const inFrame = async () =>
      (
        await change(
          "document.querySelector('iframe').contentDocument.querySelector('input').value",
        )()
      )[0];

    it.each<[string, string]>([
      ['made while the key is on its way', ''],
      ['holding an element named as the guard’s world', '<a id=cuboKeys></a>'],
    ])('presses nothing into a frame without scripts %s', async (_case, named) => {
      // Arrange
      await open(`<button id="a">Pay</button>${RECORD}`);
      await change(`document.getElementById('a').focus()`)();
      justBefore(still(named));

      // Act
      const pressed = await call('web_press', { key: 'x' });

      // Assert
      expect([JSON.stringify(pressed), await inFrame()]).toEqual([
        expect.stringMatching(/(x was not pressed|Sent x, but)/),
        '',
      ]);
    });

    describe('in a followed browser', () => {
      let launch: { readonly endpoint: string; stop(): void; readonly exited: Promise<unknown> };
      let tab: { readonly id: string; readonly number: number };

      /** A frame’s page that takes the focus once it has loaded, and tells the top page what reaches it. */
      const LEAF = `<div id="ed" contenteditable>x</div><button id="k" onclick="top.postMessage('reached', '*')">k</button>
<script>
ed.addEventListener('input', () => top.postMessage('reached', '*'));
onmessage = ({ data }) => data === 'ping' && top.postMessage('pong', '*');
onload = () => {
  focus();
  (location.search === '?key' ? k : ed).focus();
  top.postMessage('ready', '*');
};
</script>`;

      /** A frame’s page that loads another document, or a frame, when told to. */
      const IDLE = `<body><script>
let made;
onmessage = ({ data }) => {
  const [what, to] = data.split(' ');
  if (what === 'go') location = to;
  if (what === 'add') document.body.append(Object.assign(document.createElement('iframe'), { src: to }));
  if (what === 'still') {
    made = document.createElement('iframe');
    made.sandbox = 'allow-same-origin';
    made.srcdoc = '<div id=x contenteditable>x</div>';
    made.onload = () => {
      focus();
      made.contentWindow.focus();
      made.contentDocument.getElementById('x').focus();
      top.postMessage('ready', '*');
    };
    document.body.append(made);
  }
  if (what === 'ping') {
    const x = made.contentDocument.getElementById('x');
    // Text changes what it holds, and Enter adds a line to it.
    if (x.innerHTML !== 'x') top.postMessage('reached', '*');
    top.postMessage('pong', '*');
  }
};
</script>`;

      const SITE = `<p id="out"></p><script>
onmessage = ({ data }) => data === 'reached' && (out.textContent += 'reached ');
</script>`;

      /** A third name of the local server is a third site. */
      const at = (site: string, path: string) => `http://${site}:${port}${path}`;

      const inTab = async (script: string) => (await browsers.evaluate(tab.id, script))[0];

      const openThere = async (html: string) => {
        served.set('/page', `<title>Keys</title>${html}`);
        await call('web_go', { url: here('/page'), tab: tab.number });
        await call('web_snapshot', { tab: tab.number });
      };

      /** Runs `script` in the followed page just before the first key or text is sent. */
      const asSent = (script: string) => {
        const input = browsers.input.bind(browsers);
        let pending = true;
        vi.spyOn(browsers, 'input').mockImplementation(async (id, sent) => {
          if (pending && (sent.kind === 'text' || sent.kind === 'key')) {
            pending = false;
            await inTab(script);
          }
          return input(id, sent);
        });
      };

      beforeAll(async () => {
        served.set('/leaf', LEAF);
        served.set('/idle', IDLE);
        const processes = new EagerChrome(new ProfileHolders(new NodeProcesses()));
        const [launched, unlaunched] = await processes.launch(chrome!, join(folder, 'loading'));
        if (unlaunched) throw new Error(unlaunched.message);
        launch = launched;
        tab = await followed('loading', launch.endpoint);
      });

      afterAll(async () => {
        await browsers.release('loading');
        launch.stop();
        await launch.exited;
      });

      it('sends no key to a page the history brings back once the page is held', async () => {
        // Arrange
        served.set('/left', LEFT);
        await call('web_go', { url: here('/left'), tab: tab.number });
        await inTab(PAINTED);
        await openThere('<button id="a">Pay</button>');
        await inTab(`document.getElementById('a').focus()`);
        restoredOnceHeld(inTab);

        // Act
        const pressed = await call('web_press', { key: 'x', tab: tab.number });
        const there = await inTab('[document.title, i.value]');

        // Assert
        expect([pressed, there]).toEqual([NOT_SENT, ['Kept', '']]);
      });

      type Load = {
        /** The frame the page has from the start, if any. */
        readonly frame?: () => string;
        /** What the page does as the key is on its way. */
        readonly load: (key: boolean) => string;
        /** The window that says what reached the new document. */
        readonly asks: string;
      };
      const leaf = (site: string, key: boolean) => at(site, `/leaf${key ? '?key' : ''}`);
      const told = (what: string) => `window[0].postMessage('${what}', '*')`;
      const added = (src: string) =>
        `document.body.append(Object.assign(document.createElement('iframe'), { src: '${src}' }))`;
      const idle = (site: string) => () => at(site, '/idle');

      const NESTED = 'the page adds a frame that holds another site’s frame';
      const LOADS: [string, Load][] = [
        [
          'another site’s frame reloads',
          {
            frame: idle('a.localhost'),
            load: (key) => told(`go ${leaf('a.localhost', key)}`),
            asks: 'window[0]',
          },
        ],
        [
          'another site’s frame goes to a third site',
          {
            frame: idle('a.localhost'),
            load: (key) => told(`go ${leaf('b.localhost', key)}`),
            asks: 'window[0]',
          },
        ],
        [
          'a frame of the same site goes to another site',
          {
            frame: idle('127.0.0.1'),
            load: (key) => told(`go ${leaf('a.localhost', key)}`),
            asks: 'window[0]',
          },
        ],
        [
          'another site’s frame adds a frame',
          {
            frame: idle('a.localhost'),
            load: (key) => told(`add ${leaf('b.localhost', key)}`),
            asks: 'window[0][0]',
          },
        ],
        [
          'the page adds another site’s frame',
          { load: (key) => added(leaf('a.localhost', key)), asks: 'window[0]' },
        ],
        [
          NESTED,
          {
            load: (key) => added(at('a.localhost', `/wrap${key ? '?key' : ''}`)),
            asks: 'window[0][0]',
          },
        ],
        [
          'another site’s frame adds a frame that runs no script',
          {
            frame: idle('a.localhost'),
            load: () => told('still'),
            asks: 'window[0]',
          },
        ],
      ];

      it.each(
        LOADS.flatMap(([name, load]): [string, string, Load][] => [
          // A frame two levels down that the page adds does not take the focus, so a key has nothing to stray to.
          ...(name === NESTED ? [] : [['Enter', name, load] satisfies [string, string, Load]]),
          ['text', name, load],
        ]),
      )('keeps %s from a document that loads as %s', async (sent, _name, { frame, load, asks }) => {
        // Arrange
        const key = sent === 'Enter';
        served.set('/wrap', `<iframe src="${leaf('b.localhost', key)}"></iframe>`);
        await openThere(
          `<div id="e" contenteditable aria-label="Note">old</div><button id="a">Pay</button>${
            frame ? `<iframe src="${frame()}"></iframe>` : ''
          }${SITE}`,
        );
        const ref = await refOf('Note');
        await inTab(`document.getElementById('a').focus()`);
        asSent(`new Promise((done) => {
  addEventListener('message', ({ data }) => data === 'ready' && done());
  ${load(key)};
})`);

        // Act
        await (key
          ? call('web_press', { key: 'Enter', tab: tab.number })
          : call('web_type', { ref, text: 'secret', tab: tab.number }));
        const reached = await inTab(`new Promise((done) => {
  addEventListener('message', ({ data }) => data === 'pong' && done(out.textContent));
  ${asks}.postMessage('ping', '*');
})`);

        // Assert
        expect(reached).toBe('');
      });

      /** A frame that asks its owner to confirm, on its button or when told to, and tells the top page the answer. */
      const ASK = `<button id="b">Buy</button><script>
const ask = () => top.postMessage('answer ' + confirm('Sure?'), '*');
b.onclick = ask;
onmessage = ({ data }) => {
  if (data === 'focus') { focus(); b.focus(); top.postMessage('ready', '*'); }
  if (data === 'ask') setTimeout(ask);
};
</script>`;

      /**
       * The browser's owner: hears its dialogs on a connection of their own, and answers them. Cubo hears of the answer
       * on its own connection, in its own time, and holds the page until then: an answer is over once it has.
       */
      const owner = async () => {
        const [connection, failure] = await new CdpSockets().connect(launch.endpoint);
        if (failure) throw new Error(failure.message);
        const [targets] = await connection.send('Target.getTargets');
        const { targetInfos } = z
          .object({ targetInfos: z.array(z.object({ targetId: z.string(), url: z.string() })) })
          .parse(targets);
        const [attached] = await connection.send('Target.attachToTarget', {
          targetId: targetInfos.find(({ url }) => url === here('/page'))?.targetId,
          flatten: true,
        });
        const { sessionId } = z.object({ sessionId: z.string() }).parse(attached);
        const answered: unknown[] = [];
        let opened = () => {};
        const asked = new Promise<void>((resolve) => (opened = resolve));
        let cuboHeard = () => {};
        const closed = new Promise<void>((resolve) => (cuboHeard = resolve));
        let ownerHeard = () => {};
        const theirs = new Promise<void>((resolve) => (ownerHeard = resolve));
        const hear = (text: string) => {
          if (text.includes('"method":"Page.javascriptDialogClosed"')) cuboHeard();
        };
        engineHeard.add(hear);
        /** Answers the dialog that is open, if one is, and waits until Cubo has heard it closed. */
        const accept = async () => {
          const [, failure] = await connection.send(
            'Page.handleJavaScriptDialog',
            { accept: true },
            sessionId,
          );
          if (!failure) await Promise.all([theirs, closed]);
          return failure;
        };
        // A test that failed leaves no dialog to the ones after it.
        onTestFinished(async () => {
          await accept();
          engineHeard.delete(hear);
          connection.close();
        });
        connection.on(({ method, params }) => {
          if (method === 'Page.javascriptDialogOpening') opened();
          if (method !== 'Page.javascriptDialogClosed') return;
          answered.push(params.result);
          ownerHeard();
        });
        await connection.send('Page.enable', {}, sessionId);
        return {
          asked,
          /** Types as they would at the keyboard, and reads back what `script` finds. */
          type: async (focus: string, script: string) => {
            await connection.send('Runtime.evaluate', { expression: focus }, sessionId);
            await connection.send('Input.insertText', { text: 'mine' }, sessionId);
            const [read] = await connection.send(
              'Runtime.evaluate',
              { expression: script, returnByValue: true, awaitPromise: true },
              sessionId,
            );
            return Object(Reflect.get(read ?? {}, 'result')).value;
          },
          /** What has been answered so far, by anyone. */
          answered,
          accept: async () => {
            const failure = await accept();
            if (failure) throw new Error(failure.message);
          },
        };
      };

      /** What the frame was told, once it has been. */
      const answer = () =>
        inTab(`new Promise((done) => {
  const look = () => (out.textContent ? done(out.textContent) : setTimeout(look));
  look();
})`);

      it('takes the hold off though a dialog is open, so the owner types once it is closed', async () => {
        // Arrange
        await openThere(
          `<button id="a">Pay</button><input id="free"><script>a.addEventListener('keydown', () => alert('Paid'))</script>`,
        );
        await inTab(`document.getElementById('a').focus()`);
        const theirs = await owner();

        // Act
        const pressed = await call('web_press', { key: 'x', tab: tab.number });
        await theirs.asked;
        await theirs.accept();
        const typed = await theirs.type(
          `document.getElementById('free').focus()`,
          `document.getElementById('free').value`,
        );

        // Assert
        expect([pressed, typed]).toEqual([expect.stringMatching(/dialog/), 'mine']);
      });

      const ASKING = `<button id="a">Pay</button><p id="out"></p><script>
onmessage = ({ data }) => String(data).startsWith('answer') && (out.textContent += data);
</script>`;

      it.each<[string, string]>([
        ['the same site', '127.0.0.1'],
        ['another site', 'a.localhost'],
      ])(
        'leaves the dialog a key opens in a frame of %s for the browser’s owner to answer',
        async (_case, site) => {
          // Arrange
          served.set('/ask', ASK);
          await openThere(`<iframe src="${at(site, '/ask')}"></iframe>${ASKING}`);
          await inTab(`new Promise((done) => {
  addEventListener('message', ({ data }) => data === 'ready' && done());
  window[0].postMessage('focus', '*');
})`);
          const theirs = await owner();

          // Act
          await call('web_press', { key: 'Enter', tab: tab.number });
          await theirs.asked;
          const before = [...theirs.answered];
          await theirs.accept();
          const told = await answer();

          // Assert
          expect([before, theirs.answered, told]).toEqual([[], [true], 'answer true']);
        },
      );

      it.each<[string, string]>([
        ['the same site', '127.0.0.1'],
        ['another site', 'a.localhost'],
      ])(
        'leaves a dialog a frame of %s opens while a key is held for the browser’s owner',
        async (_case, site) => {
          // Arrange
          served.set('/ask', ASK);
          await openThere(`<iframe src="${at(site, '/ask')}"></iframe>${ASKING}`);
          await inTab(`document.getElementById('a').focus()`);
          const theirs = await owner();
          const input = browsers.input.bind(browsers);
          vi.spyOn(browsers, 'input').mockImplementationOnce(async (id, sent) => {
            await browsers.evaluate(tab.id, `window[0].postMessage('ask', '*')`);
            await theirs.asked;
            return input(id, sent);
          });

          // Act
          await call('web_press', { key: 'Enter', tab: tab.number });
          const before = [...theirs.answered];
          await theirs.accept();
          const told = await answer();

          // Assert
          expect([before, theirs.answered, told]).toEqual([[], [true], 'answer true']);
        },
      );

      it.each<[string, string]>([
        ['the same site', '127.0.0.1'],
        ['another site', 'a.localhost'],
      ])(
        'keeps text from a frame of %s that regains the focus as the text is sent',
        async (_case, site) => {
          // Arrange
          served.set('/editor', EDITOR);
          await openThere(
            `<div id="e" contenteditable aria-label="Note">old</div><iframe src="${at(site, '/editor')}"></iframe>`,
          );
          const ref = await refOf('Note');
          await inTab(ask('focus'));
          await inTab(`document.getElementById('e').focus()`);
          asSent(ask('regain'));

          // Act
          const typed = await call('web_type', { ref, text: 'secret', tab: tab.number });
          const held = await inTab(HOLDS);

          // Assert
          expect([typed, held]).toEqual([
            expect.stringMatching(/^ERROR Nothing was typed into .*so Cubo held the text back/),
            'x',
          ]);
        },
      );

      /** Opens another tab in front in the followed browser, as its owner would; returns what closes it. */
      const inFront = async () => {
        const [socket, unopened] = await new CdpSockets().open(launch.endpoint);
        if (unopened) throw new Error(unopened.message);
        let id = 0;
        const answers = new Map<number, (result: { targetId?: string }) => void>();
        socket.onMessage((text) => {
          const message = JSON.parse(text) as { id: number; result: { targetId?: string } };
          answers.get(message.id)?.(message.result);
        });
        const ask = (method: string, params: object) =>
          new Promise<{ targetId?: string }>((resolve) => {
            answers.set(++id, resolve);
            socket.send(JSON.stringify({ id, method, params }));
          });
        const { targetId } = await ask('Target.createTarget', { url: 'about:blank' });
        return async () => {
          await ask('Target.closeTarget', { targetId });
          socket.close();
        };
      };

      it('sends no text from a followed tab behind another to a frame a field passes its focus to', async () => {
        // Arrange
        served.set('/rewriting', rewriting(true));
        await openThere(passing(here('/rewriting')));
        await inTab('rewritten');
        const ref = await refOf('Note');
        let close: (() => Promise<void>) | undefined;
        onceHeld(async () => {
          close = await inFront();
        });
        const input = vi.spyOn(browsers, 'input');

        try {
          // Act
          const typed = await call('web_type', { ref, text: 'secret', tab: tab.number });

          // Assert
          expect([typed, input.mock.calls]).toEqual([
            expect.stringContaining('Cubo sent no text'),
            [],
          ]);
        } finally {
          await close?.();
        }
      });

      /** What a closed root holds, in an element of the page or in its body, each with the script that focuses it. */
      const inRoot = (host: string, holds: string) => `<script>
const root = ${host}.attachShadow({ mode: 'closed' });
root.innerHTML = '${holds}';
</script>`;
      const NOTE_BOX = '<div id="d" role="textbox" tabindex="0" aria-label="Note"></div>';
      const framed = (src: string) => `<iframe src="${src}"></iframe>`;
      const beside = (src: string) => `<input id="q">${framed(src)}`;
      /** A closed root inside another; the page keeps the inner one to focus what it holds. */
      const nested = (src: string) => `${NOTE_BOX}<script>
const outer = d.attachShadow({ mode: 'closed' });
outer.innerHTML = '<p></p>';
const root = outer.querySelector('p').attachShadow({ mode: 'closed' });
root.innerHTML = '${framed(src)}';
</script>`;

      type Rooted = readonly [string, (src: string) => string, 'frame' | 'field'];
      const ROOTED: readonly Rooted[] = [
        ['a frame in a closed root', (src) => `${NOTE_BOX}${inRoot('d', framed(src))}`, 'frame'],
        ['a frame in closed roots two deep', nested, 'frame'],
        [
          'a frame in a closed root of the body',
          (src) => `<p>hi</p>${inRoot('document.body', `<slot></slot>${framed(src)}`)}`,
          'frame',
        ],
        [
          'a field in a closed root with a frame beside it',
          (src) => `${NOTE_BOX}${inRoot('d', beside(src))}`,
          'field',
        ],
        [
          'a field in a closed root of the body with a frame beside it',
          (src) => `<p>hi</p>${inRoot('document.body', `<slot></slot>${beside(src)}`)}`,
          'field',
        ],
      ];

      it.each(
        ['the office’s', 'a followed'].flatMap((browser) =>
          ['in front', 'behind another'].flatMap((where) =>
            ROOTED.map(([name, html, holds]) => [name, browser, where, html, holds] as const),
          ),
        ),
      )(
        'presses a key on %s only if it is a field: %s tab, %s',
        async (_name, browser, where, html, holds) => {
          // Arrange
          served.set('/rewriting', rewriting(false));
          const page = `${html(there('/rewriting'))}${TELLS('root.querySelector("iframe").contentWindow')}`;
          const own = browser === 'the office’s';
          const closing: (() => Promise<unknown>)[] = [];
          // The office’s first tab, the one the other tests of the file drive, or the followed one.
          const open = own ? browsers.list('floor-1')[0]! : tab;
          served.set('/page', `<title>Keys</title>${page}`);
          await call('web_go', { url: here('/page'), tab: open.number });
          await call('web_snapshot', { tab: open.number });
          const run = async (script: string) => (await browsers.evaluate(open.id, script))[0];
          await run('rewritten');
          await run(holds === 'frame' ? `told('focus')` : `root.querySelector('input').focus()`);
          if (where === 'behind another') {
            if (own) {
              served.set('/front', '<title>Front</title>');
              await call('web_open', { url: here('/front') });
              const front = browsers
                .list('floor-1')
                .reduce((a, b) => (b.number > a.number ? b : a));
              closing.push(() => call('web_close', { tab: front.number }));
            } else closing.push(await inFront());
          }

          try {
            // Act
            const pressed = await call('web_press', { key: 'x', tab: open.number });
            const heard = await run(`told('holds')`);
            const typed = await run(`root.querySelector('input')?.value ?? ''`);

            // Assert
            expect([pressed, heard, typed]).toEqual(
              holds === 'frame'
                ? [expect.stringContaining('Cubo sent no key'), 'holds:x', '']
                : [{ isError: false, text: expect.stringMatching(/^Pressed x/) }, 'holds:x', 'x'],
            );
          } finally {
            for (const close of closing.reverse()) await close();
          }
        },
      );

      /** A page whose body keeps a field in a closed root, opened in the office’s own tab or the followed one. */
      const hiddenField = async (browser: string) => {
        const open = browser === 'the office’s' ? browsers.list('floor-1')[0]! : tab;
        served.set(
          '/page',
          `<title>Keys</title><p>hi</p>${inRoot('document.body', '<slot></slot><input>')}`,
        );
        await call('web_go', { url: here('/page'), tab: open.number });
        await call('web_snapshot', { tab: open.number });
        asked = [];
        whileAsked = undefined;
        const run = async (script: string) => (await browsers.evaluate(open.id, script))[0];
        return {
          press: () => call('web_press', { key: 'x', tab: open.number }),
          focus: () => run(`root.querySelector('input').focus()`),
          blur: () => run(`root.querySelector('input').blur()`),
          typed: () => run(`root.querySelector('input').value`),
        };
      };
      const card = () => asked.map(({ detail, live }) => [detail, live?.unread]);
      const BROWSERS = ['the office’s', 'a followed'];
      const NOTHING_CARD = ['x → the page itself: nothing has focus', undefined];
      const WITHIN_CARD = ["x → something inside a part of this page that Cubo can't read", true];
      const PRESSED = { isError: false, text: expect.stringMatching(/^Pressed x/) };

      /** Notes each key the page hears. */
      const HEARS = `window.heard = ''; addEventListener('keydown', ({ key }) => (window.heard += key));`;
      const BODILESS: readonly [string, string, string, string][] = [
        [
          'an SVG file',
          '/page.svg',
          `<svg xmlns="http://www.w3.org/2000/svg"><script>${HEARS.replace('=>', '=&gt;')}</script></svg>`,
          '1',
        ],
        [
          'a page whose body was removed',
          '/page',
          `<p>hi</p><script>${HEARS}</script>`,
          'document.body.remove()',
        ],
      ];

      it.each(BROWSERS.flatMap((browser) => BODILESS.map((page) => [browser, ...page] as const)))(
        'in %s browser, sends the key approved for %s with nothing focused',
        async (browser, _case, path, html, then) => {
          // Arrange
          const open = browser === 'the office’s' ? browsers.list('floor-1')[0]! : tab;
          served.set(path, html);
          await call('web_go', { url: here(path), tab: open.number });
          await browsers.evaluate(open.id, then);
          asked = [];
          whileAsked = undefined;

          // Act
          const pressed = await call('web_press', { key: 'x', tab: open.number });
          const [heard] = await browsers.evaluate(open.id, 'window.heard');

          // Assert
          expect([pressed, card(), heard]).toEqual([PRESSED, [NOTHING_CARD], 'x']);
        },
      );

      it.each(BROWSERS)(
        'says something has the focus in a closed root of the body, in %s browser',
        async (browser) => {
          // Arrange
          const page = await hiddenField(browser);
          await page.focus();

          // Act
          const pressed = await page.press();

          // Assert
          expect([pressed, card(), await page.typed()]).toEqual([PRESSED, [WITHIN_CARD], 'x']);
        },
      );

      it.each(BROWSERS)(
        'says nothing has the focus when Chrome confirms it, in %s browser',
        async (browser) => {
          // Arrange
          const page = await hiddenField(browser);

          // Act
          const pressed = await page.press();

          // Assert
          expect([pressed, card(), await page.typed()]).toEqual([PRESSED, [NOTHING_CARD], '']);
        },
      );

      it.each(BROWSERS)(
        'asks again when a hidden field is focused while asked about nothing, in %s browser',
        async (browser) => {
          // Arrange
          const page = await hiddenField(browser);
          whileAsked = page.focus;

          // Act
          const pressed = await page.press();

          // Assert
          expect([pressed, card(), await page.typed()]).toEqual([
            PRESSED,
            [NOTHING_CARD, WITHIN_CARD],
            'x',
          ]);
        },
      );

      it.each(BROWSERS)(
        'sends no key approved for nothing to a hidden field focused before the last look, in %s browser',
        async (browser) => {
          // Arrange
          const page = await hiddenField(browser);
          onceHeld(page.focus);

          // Act
          const pressed = await page.press();

          // Assert
          expect([pressed, await page.typed()]).toEqual([
            expect.stringMatching(/Cubo sent no key\. Focus is now on something inside/),
            '',
          ]);
        },
      );

      it.each(BROWSERS)(
        'sends no key approved for a hidden field once it has lost the focus, in %s browser',
        async (browser) => {
          // Arrange
          const page = await hiddenField(browser);
          await page.focus();
          onceHeld(page.blur);

          // Act
          const pressed = await page.press();

          // Assert
          expect([pressed, await page.typed()]).toEqual([
            expect.stringMatching(/Cubo sent no key\. Focus is now on the page itself/),
            '',
          ]);
        },
      );

      it.each(BROWSERS)(
        'sends no key to a frame that takes the focus while a field is being looked at, in %s browser',
        async (browser) => {
          // Arrange
          const open = browser === 'the office’s' ? browsers.list('floor-1')[0]! : tab;
          served.set('/rewriting', rewriting(false));
          served.set(
            '/page',
            `<title>Keys</title><input id="a"><iframe src="${there('/rewriting')}"></iframe>${TELLS('window[0]')}`,
          );
          await call('web_go', { url: here('/page'), tab: open.number });
          await call('web_snapshot', { tab: open.number });
          const run = async (script: string) => (await browsers.evaluate(open.id, script))[0];
          await run('rewritten');
          await run(`told('focus')`);
          await run(`a.focus()`);
          onceHeld(async () => {
            ahead = (method) =>
              method === 'DOM.describeNode'
                ? `document.querySelector('iframe').focus()`
                : undefined;
          });

          // Act
          const pressed = await call('web_press', { key: 'x', tab: open.number });

          // Assert
          expect([pressed, await run(`told('holds')`), await run('a.value')]).toEqual([
            expect.stringMatching(/Cubo sent no key\. Focus is now on a frame/),
            'holds:x',
            '',
          ]);
        },
      );

      it('sends no key once the focus moved, and says where it is', async () => {
        // Arrange
        await openThere(`<button id="a">Pay</button><button id="o">Other</button>`);
        await inTab(`document.getElementById('a').focus()`);
        const hold = browsers.hold.bind(browsers);
        vi.spyOn(browsers, 'hold').mockImplementationOnce(async (...args) => {
          const held = await hold(...args);
          await inTab(`document.getElementById('o').focus()`);
          return held;
        });
        const input = vi.spyOn(browsers, 'input');

        // Act
        const pressed = await call('web_press', { key: 'Enter', tab: tab.number });

        // Assert
        expect([pressed, input.mock.calls]).toEqual([
          expect.stringMatching(/Cubo sent no key\. Focus is now on - button "Other"/),
          [],
        ]);
      });

      it('sends no text once the focus moved, and says where it is', async () => {
        // Arrange
        await openThere(
          `<div id="e" contenteditable aria-label="Note">old</div><button id="a">Pay</button>`,
        );
        const ref = await refOf('Note');
        const hold = browsers.hold.bind(browsers);
        vi.spyOn(browsers, 'hold').mockImplementationOnce(async (...args) => {
          const held = await hold(...args);
          await inTab(`document.getElementById('a').focus()`);
          return held;
        });
        const input = vi.spyOn(browsers, 'input');

        // Act
        const typed = await call('web_type', { ref, text: 'secret', tab: tab.number });

        // Assert
        expect([typed, input.mock.calls]).toEqual([
          expect.stringMatching(/Cubo sent no text\. Focus is now on - button "Pay"/),
          [],
        ]);
      });

      it('types into an editor with markup of its own', async () => {
        // Arrange
        await openThere(RICH);
        const ref = await refOf('Note');

        // Act
        const typed = await call('web_type', { ref, text: 'today', tab: tab.number });
        const held = await inTab('e.textContent');

        // Assert
        expect([typed, held]).toEqual([
          { isError: false, text: expect.stringMatching(/^Typed into/) },
          expect.stringContaining('today'),
        ]);
      });

      it('sends no key when a frame of another site loads its address again after it was last read', async () => {
        // Arrange
        served.set(
          '/again',
          `<input id="i"><script>
addEventListener('keydown', () => top.postMessage('reached', '*'), true);
onmessage = ({ data }) => data === 'focus' && (focus(), i.focus(), top.postMessage('ready', '*'));
</script>`,
        );
        await openThere(`<iframe src="${at('a.localhost', '/again')}"></iframe>${SITE}`);
        const focused = `new Promise((done) => {
  addEventListener('message', ({ data }) => data === 'ready' && done());
  window[0].postMessage('focus', '*');
})`;
        await inTab(focused);
        const hold = browsers.hold.bind(browsers);
        vi.spyOn(browsers, 'hold').mockImplementationOnce(async (...held) => {
          await inTab(`new Promise((done) => {
  const frame = document.querySelector('iframe');
  frame.onload = () => done(true);
  frame.src = frame.src;
})`);
          await inTab(focused);
          return hold(...held);
        });

        // Act
        const pressed = await call('web_press', { key: 'Enter', tab: tab.number });
        const reached = await inTab(
          'new Promise((done) => setTimeout(() => done(out.textContent)))',
        );

        // Assert
        expect([pressed, reached]).toEqual([
          expect.stringContaining('no longer in a frame showing what was approved'),
          '',
        ]);
      });

      it.each([3, 4])(
        'does not refuse a key on a page with frames %i sites deep',
        async (depth) => {
          // Arrange
          const sites = ['a', 'b', 'c', 'd'].map((name) => `${name}.localhost`);
          for (let level = 1; level < depth; level += 1)
            served.set(
              `/deep${level}`,
              `<iframe src="${at(sites[level]!, `/deep${level + 1}`)}"></iframe>`,
            );
          served.set(`/deep${depth}`, '<p>bottom</p>');
          await openThere(
            `<button id="a">Pay</button><iframe src="${at(sites[0]!, '/deep1')}"></iframe>`,
          );
          await inTab(`document.getElementById('a').focus()`);

          // Act
          const pressed = await call('web_press', { key: 'Enter', tab: tab.number });

          // Assert
          expect(pressed).toEqual({
            isError: false,
            text: expect.stringMatching(/^Pressed Enter\./),
          });
        },
      );
    });

    it('presses nothing elsewhere on a followed page with an element named as the guard’s world', async () => {
      // Arrange: a followed browser has no script of the office’s at the start of its documents.
      const process = new EagerChrome(new ProfileHolders(new NodeProcesses()));
      const [launch, unlaunched] = await process.launch(chrome!, join(folder, 'followed'));
      if (unlaunched) throw new Error(unlaunched.message);
      try {
        const tab = await followed('followed', launch.endpoint);
        await browsers.evaluate(
          tab.id,
          `document.body.innerHTML = '<a id="cuboKeys"></a><button id="a">Pay</button><button id="b">Delete</button>';
window.heard = [];
addEventListener('click', (event) => heard.push(event.target.id), true);
document.getElementById('a').focus()`,
        );
        const input = browsers.input.bind(browsers);
        let moved = false;
        vi.spyOn(browsers, 'input').mockImplementation(async (id, sent) => {
          if (!moved) await browsers.evaluate(tab.id, `document.getElementById('b').focus()`);
          moved = true;
          return input(id, sent);
        });

        // Act
        const pressed = await call('web_press', { key: 'Enter', tab: tab.number });
        const [heard] = await browsers.evaluate(tab.id, 'heard');

        // Assert
        expect([pressed, heard]).toEqual([
          expect.stringMatching(/^ERROR Enter was not pressed/),
          [],
        ]);
      } finally {
        await browsers.release('followed');
        launch.stop();
        await launch.exited;
      }
    });

    const DELEGATING = `<div id="w" role="textbox" tabindex="0" aria-label="Note"><textarea></textarea><input></div>
<notes-box aria-label="Own"></notes-box>
<script>
w.addEventListener('focus', () => w.querySelector('textarea').focus());
customElements.define('notes-box', class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open', delegatesFocus: true }).innerHTML = '<textarea></textarea>';
    this.setAttribute('role', 'textbox');
  }
});
</script>`;

    it.each<[string, string, string]>([
      ['a box that passes the focus to a field in it', 'Note', "w.querySelector('textarea').value"],
      [
        'an element that delegates its focus',
        'Own',
        "document.querySelector('notes-box').shadowRoot.firstChild.value",
      ],
    ])('types into %s, and presses Enter there', async (_case, name, held) => {
      // Arrange
      await open(DELEGATING);
      const ref = await refOf(name);

      // Act
      const typed = await call('web_type', { ref, text: 'today', submit: true });
      const [value] = await change(held)();

      // Assert
      expect([typed, value]).toEqual([
        { isError: false, text: expect.stringMatching(/pressed Enter/) },
        'today\n',
      ]);
    });

    it('types nothing once the focus moved to another field inside the box it was read in', async () => {
      // Arrange
      await open(DELEGATING);
      const ref = await refOf('Note');
      justBefore("w.querySelector('input').focus()");

      // Act
      const typed = await call('web_type', { ref, text: 'secret' });
      const [held] = await change("[...w.children].map((each) => each.value).join('')")();

      // Assert
      expect([typed, held]).toEqual([
        expect.stringMatching(/^ERROR Nothing was typed into .*so Cubo held the text back/),
        '',
      ]);
    });

    /** Runs `script` once the page has been read for the last time and held, before the text is sent. */
    const onceHeld = (run: () => Promise<unknown>) => {
      const hold = browsers.hold.bind(browsers);
      vi.spyOn(browsers, 'hold').mockImplementationOnce(async (...args) => {
        const held = await hold(...args);
        await run();
        return held;
      });
    };
    const NOTE = `<div id="e" contenteditable aria-label="Note">old</div>`;
    /** An element whose closed shadow root holds its editor, and a frame. */
    const CLOSED = (
      frame: string,
    ) => `<closed-note role="textbox" aria-label="Note"></closed-note><script>
customElements.define('closed-note', class extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'closed', delegatesFocus: true });
    root.innerHTML = '<div contenteditable>old</div><iframe src="${frame}"></iframe>';
    window.takes = () => new Promise((done) => {
      addEventListener('message', ({ data }) => data === 'ready' && done());
      root.querySelector('iframe').contentWindow.postMessage('focus', '*');
    });
    window.kept = () => root.querySelector('div').textContent;
  }
});
</script>`;

    it.each<[string, string, string]>([
      ['another element', `document.getElementById('o').focus()`, '- textbox "Other"'],
      ['nothing', `document.activeElement.blur()`, 'the page itself: nothing has focus'],
      ['a frame', ask('focus'), 'a frame'],
    ])(
      'sends no text once the focus moved to %s, and says where it is',
      async (_case, move, now) => {
        // Arrange
        served.set('/editor', EDITOR);
        await open(
          `${NOTE}<div id="o" contenteditable aria-label="Other">x</div><iframe src="${there('/editor')}"></iframe>`,
        );
        const ref = await refOf('Note');
        onceHeld(() => change(move)());
        const input = vi.spyOn(browsers, 'input');

        // Act
        const typed = await call('web_type', { ref, text: 'secret', submit: true });

        // Assert
        expect([typed, input.mock.calls]).toEqual([
          expect.stringMatching(
            new RegExp(
              `^ERROR Nothing was typed into .*the focus moved off it, so Cubo sent no text\\. Focus is now on ${now}.*Enter was not pressed\\.$`,
            ),
          ),
          [],
        ]);
      },
    );

    const BUTTONS = `<button id="a">Pay</button><button id="o">Other</button>`;
    const PAY_FOCUSED = `document.getElementById('a').focus()`;

    it.each<[string, string, string, string]>([
      ['another element', PAY_FOCUSED, `document.getElementById('o').focus()`, '- button "Other"'],
      [
        'nothing',
        PAY_FOCUSED,
        'document.activeElement.blur()',
        'the page itself: nothing has focus',
      ],
      ['a frame', PAY_FOCUSED, ask('focus'), 'a frame'],
      [
        'an element, from the page itself,',
        'document.activeElement.blur()',
        `document.getElementById('o').focus()`,
        '- button "Other"',
      ],
    ])(
      'sends no key once the focus moved to %s, and says where it is',
      async (_case, approved, move, now) => {
        // Arrange
        served.set('/editor', EDITOR);
        await open(`${BUTTONS}<iframe src="${there('/editor')}"></iframe>`);
        await change(approved)();
        onceHeld(() => change(move)());
        const input = vi.spyOn(browsers, 'input');

        // Act
        const pressed = await call('web_press', { key: 'Enter' });

        // Assert
        expect([pressed, input.mock.calls]).toEqual([
          expect.stringMatching(
            new RegExp(
              `^ERROR Enter was not pressed: the focus moved off what was approved, so Cubo sent no key\\. Focus is now on ${now}`,
            ),
          ),
          [],
        ]);
      },
    );

    it('says where the focus went when it left a frame approved for a key', async () => {
      // Arrange
      served.set('/editor', EDITOR);
      await open(`${BUTTONS}<iframe src="${there('/editor')}"></iframe>`);
      await change(ask('focus'))();
      onceHeld(() => change(`document.getElementById('o').focus()`)());

      // Act
      const pressed = await call('web_press', { key: 'x' });

      // Assert
      expect(pressed).toEqual(
        expect.stringMatching(
          /^ERROR Nothing was sent to the page\. The focus is no longer in a frame showing what was approved\. Focus is now on - button "Other"/,
        ),
      );
    });

    it('presses no Enter once the focus moved after typing, and says the text is in', async () => {
      // Arrange
      await open(`<input id="i" aria-label="Note">${BUTTONS}${RECORD}`);
      const ref = await refOf('Note');
      onceHeld(() => change(`document.getElementById('o').focus()`)());
      const input = vi.spyOn(browsers, 'input');

      // Act
      const typed = await call('web_type', { ref, text: 'today', submit: true });
      const [value] = await change(`document.getElementById('i').value`)();

      // Assert
      expect([typed, value, input.mock.calls]).toEqual([
        expect.stringMatching(
          /^ERROR Typed, but Enter was not pressed\. The focus moved off the element approved\. Focus is now on - button "Other".*Do not type it again/,
        ),
        'today',
        [],
      ]);
    });

    it.each<[string, string]>([
      ['an element', 'a'],
      ['the page itself', ''],
    ])(
      'sends no key approved for %s to a frame that rewrote itself and regained the focus',
      async (_case, approved) => {
        // Arrange: a document that opens itself again can listen ahead of the office's guard.
        served.set(
          '/rewritten',
          `<script>onload = () => setTimeout(() => {
  document.open();
  let heard = '';
  addEventListener('keydown', () => (heard += 'key'), true);
  addEventListener('message', ({ data }) => {
    if (data === 'focus') { focus(); parent.postMessage('ready', '*'); }
    if (data === 'regain') { window.focus(); parent.postMessage('ready', '*'); }
    if (data === 'holds') parent.postMessage('holds:' + heard, '*');
  });
  document.write('<p>x</p>');
  document.close();
  parent.postMessage('rewritten', '*');
})</script>`,
        );
        await open(
          `<button id="a">Pay</button><script>window.rewritten = new Promise((done) => addEventListener('message', ({ data }) => data === 'rewritten' && done(true)))</script><iframe src="${there('/rewritten')}"></iframe>`,
        );
        await change('rewritten')();
        await change(ask('focus'))();
        await change(
          approved ? `document.getElementById('a').focus()` : 'document.activeElement.blur()',
        )();
        onceHeld(() => change(ask('regain'))());

        // Act
        const pressed = await call('web_press', { key: 'x' });
        const [heard] = await change(HOLDS)();

        // Assert
        expect([pressed, heard]).toEqual([expect.stringContaining('Cubo sent no key'), '']);
      },
    );

    it('still presses a key on an editor inside a closed shadow root', async () => {
      // Arrange
      await open(CLOSED('about:blank'));
      await change(`document.querySelector('closed-note').focus()`)();

      // Act
      const pressed = await call('web_press', { key: 'x' });
      const [kept] = await change('kept()')();

      // Assert
      expect([pressed, kept]).toEqual([expect.anything(), expect.stringContaining('x')]);
    });

    it('gives an editor built on EditContext no text once the focus is elsewhere', async () => {
      // Arrange
      await open(
        `<div id="e" role="textbox" tabindex="0" aria-label="Note">old</div><button id="a">Pay</button>
<script>
window.heard = '';
e.editContext = new EditContext();
e.editContext.addEventListener('textupdate', ({ text }) => (heard += text));
</script>`,
      );
      const ref = await refOf('Note');
      onceHeld(() => change(`document.getElementById('a').focus()`)());

      // Act
      const typed = await call('web_type', { ref, text: 'secret' });
      const [heard] = await change('heard')();

      // Assert
      expect([typed, heard]).toEqual([expect.stringContaining('Cubo sent no text'), '']);
    });

    it.each<[string, string]>([
      [
        'stops the text the browser tells of',
        `if (type === 'textInput') event.stopImmediatePropagation()`,
      ],
      ['only listens', ''],
    ])(
      'sends no text to a frame that regained the focus and, having rewritten itself, %s',
      async (_case, listens) => {
        // Arrange: a document that opens itself again can listen ahead of the office's guard.
        served.set(
          '/rewritten',
          `<script>onload = () => setTimeout(() => {
  document.open();
  for (const type of ['beforeinput', 'textInput'])
    addEventListener(type, (event) => { ${listens} }, true);
  addEventListener('message', ({ data }) => {
    if (data === 'focus') { focus(); document.getElementById('ed').focus(); parent.postMessage('ready', '*'); }
    if (data === 'regain') { window.focus(); parent.postMessage('ready', '*'); }
    if (data === 'holds') parent.postMessage('holds:' + document.getElementById('ed').textContent, '*');
  });
  document.write('<div id=ed contenteditable>x</div>');
  document.close();
  parent.postMessage('rewritten', '*');
})</script>`,
        );
        await open(
          `${NOTE}<script>window.rewritten = new Promise((done) => addEventListener('message', ({ data }) => data === 'rewritten' && done(true)))</script><iframe src="${there('/rewritten')}"></iframe>`,
        );
        const ref = await refOf('Note');
        await change('rewritten')();
        await change(ask('focus'))();
        await change(`document.getElementById('e').focus()`)();
        onceHeld(() => change(ask('regain'))());

        // Act
        const typed = await call('web_type', { ref, text: 'secret' });
        const [held] = await change(HOLDS)();

        // Assert
        expect([typed, held]).toEqual([expect.stringContaining('Cubo sent no text'), 'x']);
      },
    );

    it('sends no text to a frame inside the closed root of the element it was approved for', async () => {
      // Arrange
      served.set('/frame', FRAME);
      await open(`${CLOSED(there('/frame'))}${RECORD}`);
      const ref = await refOf('Note');
      onceHeld(() => change('takes()')());
      const input = vi.spyOn(browsers, 'input');

      // Act
      const typed = await call('web_type', { ref, text: 'secret' });

      // Assert
      expect([typed, input.mock.calls]).toEqual([expect.stringContaining('Cubo sent no text'), []]);
    });

    it.each<[string, string, string]>([
      [
        'a page in design mode',
        `<body role="textbox" aria-label="Note"><p>old</p><script>document.designMode = 'on'</script></body>`,
        'document.body.textContent',
      ],
      ['an editor inside a closed shadow root', CLOSED('about:blank'), 'kept()'],
      [
        'an editor built on EditContext',
        `<div id="e" role="textbox" tabindex="0" aria-label="Note" contenteditable></div>
<script>window.heard = ''; e.editContext = new EditContext(); e.editContext.addEventListener('textupdate', ({ text }) => (heard += text));</script>`,
        'heard',
      ],
    ])('still types into %s', async (_case, html, held) => {
      // Arrange
      await open(html);
      // The body is numbered by the outline alone: nothing finds it by its words.
      const ref = html.startsWith('<body') ? 1 : await refOf('Note');

      // Act
      const typed = await call('web_type', { ref, text: 'today' });
      const [value] = await change(held)();

      // Assert
      expect([typed, value]).toEqual([expect.anything(), expect.stringContaining('today')]);
    });

    /**
     * A frame’s page that opens itself again, so that it listens ahead of the office’s guard, and tells what it was sent:
     * its keys, and the text of its editor, built on EditContext or not.
     */
    const rewriting = (editContext: boolean) => `<script>onload = () => setTimeout(() => {
  document.open();
  let heard = '';
  addEventListener('keydown', () => (heard += 'key:'), true);
  addEventListener('message', ({ data }) => {
    const ed = document.getElementById('ed');
    if (data === 'focus') { focus(); ed.focus(); top.postMessage('ready', '*'); }
    if (data === 'holds') top.postMessage('holds:' + heard + ed.textContent, '*');
  });
  document.write('<div id=ed tabindex=0${editContext ? '' : ' contenteditable'}>x</div>');
  document.close();
  if (${editContext}) {
    const context = new EditContext();
    document.getElementById('ed').editContext = context;
    context.addEventListener('textupdate', ({ text }) => (heard += text));
  }
  top.postMessage('rewritten', '*');
})</script>`;
    /** The page’s end of it: `told` has the frame given by `frame` do something, and answers what it says. */
    const TELLS = (frame: string) => `<script>
window.rewritten = new Promise((done) => addEventListener('message', ({ data }) => data === 'rewritten' && done(true)));
window.told = (what) => new Promise((done) => {
  addEventListener('message', ({ data }) => (data === 'ready' || String(data).startsWith('holds:')) && done(data));
  ${frame}.postMessage(what, '*');
});
</script>`;
    /** Puts the frame in a closed shadow root of the page’s body. */
    const inBody = (frame: string) => `<p>hi</p><script>
const root = document.body.attachShadow({ mode: 'closed' });
root.innerHTML = '<slot></slot><iframe src="${frame}"></iframe>';
</script>${TELLS("root.querySelector('iframe').contentWindow")}`;
    /** An element that keeps the focus to itself, with the frame in its closed shadow root. */
    const inBox = (frame: string) =>
      `<div id="d" role="textbox" tabindex="0" aria-label="Note"></div><script>
const root = d.attachShadow({ mode: 'closed' });
root.innerHTML = '<iframe src="${frame}"></iframe>';
</script>${TELLS("root.querySelector('iframe').contentWindow")}`;
    const told = async (what: string) => (await change(`told('${what}')`)())[0];
    /** A field that hands the focus it gets on to the frame it holds. */
    const passing = (frame: string) =>
      `<div id="w" role="textbox" tabindex="0" aria-label="Note"><iframe contenteditable src="${frame}"></iframe></div>
<script>w.addEventListener('focus', () => w.firstElementChild.focus())</script>${TELLS('window[0]')}`;

    it('sends no key approved for the page to a frame in a closed root of its body', async () => {
      // Arrange
      served.set('/rewriting', rewriting(false));
      await open(inBody(there('/rewriting')));
      await change('rewritten')();
      onceHeld(() => change(`told('focus')`)());
      const input = vi.spyOn(browsers, 'input');

      // Act
      const pressed = await call('web_press', { key: 'x' });
      const heard = await told('holds');

      // Assert
      expect([pressed, input.mock.calls, heard]).toEqual([
        expect.stringMatching(
          /^ERROR x was not pressed: the focus is inside .*, where Cubo can't see, so Cubo sent no key/,
        ),
        [],
        'holds:x',
      ]);
    });

    it.each<[string, boolean]>([
      ['an editor', false],
      ['an editor built on EditContext', true],
    ])(
      'sends no text approved for an editable body to %s in a closed root of the body',
      async (_case, editContext) => {
        // Arrange
        served.set('/rewriting', rewriting(editContext));
        await open(
          `<body contenteditable role="textbox" aria-label="Note">${inBody(there('/rewriting'))}</body>`,
        );
        await change('rewritten')();
        onceHeld(() => change(`told('focus')`)());
        const input = vi.spyOn(browsers, 'input');

        // Act: the body is numbered by the outline alone.
        const typed = await call('web_type', { ref: 1, text: 'secret' });
        const heard = await told('holds');

        // Assert
        expect([typed, input.mock.calls, heard]).toEqual([
          expect.stringMatching(
            /^ERROR Nothing was typed into .*the focus is inside .*, where Cubo can't see/,
          ),
          [],
          'holds:x',
        ]);
      },
    );

    it('sends no key from a tab behind another to a frame in the closed root of what was approved', async () => {
      // Arrange: a tab of the office’s own browser that nothing was done in yet, with another opened after it.
      served.set('/rewriting', rewriting(false));
      served.set('/own', `<title>Own</title>${inBox(there('/rewriting'))}`);
      served.set('/front', '<title>Front</title>');
      const before = browsers.list('floor-1').length;
      await call('web_open', { url: here('/own') });
      const own = browsers.list('floor-1')[before]!;
      await browsers.evaluate(own.id, 'rewritten');
      await browsers.evaluate(own.id, `told('focus')`);
      await call('web_open', { url: here('/front') });
      const front = browsers.list('floor-1')[before + 1]!;
      asked = [];

      try {
        // Act
        const pressed = await call('web_press', { key: 'x', tab: own.number });
        const [heard] = await browsers.evaluate(own.id, `told('holds')`);

        // Assert
        expect([pressed, heard]).toEqual([expect.stringContaining('Cubo sent no key'), 'holds:x']);
      } finally {
        await call('web_close', { tab: front.number });
        await call('web_close', { tab: own.number });
      }
    });

    it('sends no key when another frame takes the focus while the approved frame’s address is read', async () => {
      // Arrange
      served.set('/editor', EDITOR);
      served.set('/rewriting', rewriting(false));
      await open(
        `<iframe src="${there('/editor')}"></iframe><iframe id="other" src="${there('/rewriting')}"></iframe>${TELLS("document.getElementById('other').contentWindow")}`,
      );
      await change('rewritten')();
      await change(ask('focus'))();
      onceHeld(async () => {
        const read = browsers.framedAddress.bind(browsers);
        vi.spyOn(browsers, 'framedAddress').mockImplementationOnce(async (id, expression) => {
          const framed = await read(id, expression);
          await change(`told('focus')`)();
          return framed;
        });
      });

      // Act
      const pressed = await call('web_press', { key: 'x' });
      const heard = await told('holds');

      // Assert
      expect([pressed, heard]).toEqual([
        expect.stringContaining('no longer in a frame showing what was approved'),
        'holds:x',
      ]);
    });

    it.each<[string, (src: string) => string]>([
      ['an object', (src) => `<object data="${src}" tabindex="0"></object>`],
      ['an embed', (src) => `<embed src="${src}" tabindex="0">`],
    ])(
      'sends no key to a document inside %s that rewrote itself, and says the focus is inside',
      async (_case, element) => {
        // Arrange
        served.set('/rewriting', rewriting(false));
        await open(`${element(there('/rewriting'))}${TELLS('window[0]')}`);
        await change('rewritten')();
        await change(`document.querySelector('object, embed').focus()`)();
        await change(`told('focus')`)();

        // Act
        const pressed = await call('web_press', { key: 'x' });
        const heard = await told('holds');

        // Assert
        expect([pressed, heard]).toEqual([
          expect.stringMatching(
            /^ERROR x was not pressed: the focus is inside - (object|embed|[a-z]+).*, where Cubo can't see, so Cubo sent no key\./,
          ),
          'holds:x',
        ]);
      },
    );

    it('says the focus is inside the element approved when a frame in its closed root has it', async () => {
      // Arrange
      served.set('/rewriting', rewriting(false));
      await open(inBox(there('/rewriting')));
      await change('rewritten')();
      await change('d.focus()')();
      onceHeld(() => change(`told('focus')`)());

      // Act
      const pressed = await call('web_press', { key: 'x' });

      // Assert
      expect(pressed).toEqual(
        expect.stringMatching(
          /the focus is inside - textbox "Note" \[ref=\d+\], where Cubo can't see/,
        ),
      );
    });

    /** Runs `run` just before the page is looked at for the focus, the last thing before a send. */
    const beforeLook = (run: () => Promise<unknown>) => {
      sending = (expression) => {
        if (!expression.includes('"do":"focusOn"')) return undefined;
        sending = undefined;
        return run();
      };
    };

    it.each<[string, (src: string) => string]>([
      [
        'a frame that takes text',
        (src) => `<iframe contenteditable aria-label="Note" src="${src}">`,
      ],
      [
        'a frame with the role of a field',
        (src) => `<iframe role="textbox" aria-label="Note" src="${src}">`,
      ],
      ['an object', (src) => `<object contenteditable aria-label="Note" data="${src}">`],
      ['an embed', (src) => `<embed role="textbox" aria-label="Note" src="${src}">`],
    ])('asks nothing and types nothing into %s', async (_case, element) => {
      // Arrange
      served.set('/rewriting', rewriting(true));
      await open(`${element(there('/rewriting'))}${TELLS('window[0]')}`);
      await change('rewritten')();
      const input = vi.spyOn(browsers, 'input');

      // Act: a frame is numbered by the outline alone.
      const typed = await call('web_type', { ref: 1, text: 'secret', submit: true });

      // Assert
      expect([typed, asked, input.mock.calls]).toEqual([
        expect.stringMatching(
          /^ERROR Nothing was typed into .*document of its own.*Enter was not pressed/,
        ),
        [],
        [],
      ]);
    });

    it('sends no text to a frame that the field approved passes its focus to', async () => {
      // Arrange
      // A frame of the page's own site takes the focus as it is handed to it, so it is what has it when read.
      served.set('/rewriting', rewriting(true));
      await open(passing(here('/rewriting')));
      await change('rewritten')();
      const ref = await refOf('Note');
      const input = vi.spyOn(browsers, 'input');

      // Act
      const typed = await call('web_type', { ref, text: 'secret' });

      // Assert
      expect([typed, input.mock.calls]).toEqual([expect.stringContaining('Cubo sent no text'), []]);
    });

    it('sends no key to a frame in a closed root of the body that comes back after the question', async () => {
      // Arrange: a plain body is put in front of the real one, and taken away again before the look.
      served.set('/rewriting', rewriting(false));
      await open(
        `${inBody(there('/rewriting'))}<script>
const real = document.body, plain = document.createElement('body');
window.cover = () => document.documentElement.insertBefore(plain, real);
window.uncover = () => plain.remove();
</script>`,
      );
      await change('rewritten')();
      onceHeld(async () => {
        await change(`told('focus')`)();
        await change('cover() && 1')();
        beforeLook(() => change('uncover()')());
      });

      // Act
      const pressed = await call('web_press', { key: 'x' });
      const heard = await told('holds');

      // Assert
      expect([pressed, heard]).toEqual([expect.stringContaining('Cubo sent no key'), 'holds:x']);
    });

    it('names a frame of another site by the address it shows now', async () => {
      // Arrange: the frame has left the address its element was written with.
      served.set('/moved', FRAME);
      await open(`<iframe title="Help" src="${here('/frame')}"></iframe>${RECORD}`);
      await change(`new Promise((done) => {
  const frame = document.querySelector('iframe');
  frame.onload = done;
  frame.contentWindow.location = '${there('/moved')}';
})`)();
      await change(ask('focus'))();

      // Act
      await call('web_press', { key: 'b' });

      // Assert
      expect(asked[0]?.detail).toBe(
        `b → a frame: "Help", anything inside this frame, now showing ${there('/moved')}`,
      );
    });
  });
});
