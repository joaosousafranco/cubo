import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { build } from 'vite';
import { aFloor } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { listeningOffice } from '../../../../test/ListeningOffice';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds } from '../../../../test/TestSystem';
import { CdpFields } from '../../../adapters/cdp-fields/CdpFields';
import { CdpSockets } from '../../../adapters/cdp-sockets/CdpSockets';
import { ChromeBrowserEngines } from '../../../adapters/chrome-browser-engines/ChromeBrowserEngines';
import { ChromeLocations } from '../../../adapters/chrome-locations/ChromeLocations';
import { ChromeProcess } from '../../../adapters/chrome-process/ChromeProcess';
import { ProfileHolders } from '../../../adapters/chrome-process/ProfileHolders';
import { NodeProcesses } from '../../../adapters/node-processes/NodeProcesses';
import { QuietRemover } from '../../../adapters/quiet-remover/QuietRemover';
import type { OfficeDataFolder } from '../../../app/office-data-folder/OfficeDataFolder';
import type { Floor } from '../../../domain/models/Floor';
import { FloorBrowsers } from '../../../domain/services/floor-browsers/FloorBrowsers';
import type {
  LiveAction,
  TaskTerminalAccess,
} from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import type { OfficeTool } from '../office-tool/OfficeTool';
import { Countdowns } from './Countdowns';
import { PageScripts } from './PageScripts';
import { WebKeys } from './WebKeys';
import { WebTools } from './WebTools';

const models = new TestModels();

const chrome = new ChromeLocations().find();

const FORM = `<title>Form</title>
<label for="n">Name</label><input id="n">
<select id="s" aria-label="Size"><option>S</option><option>L</option></select>
<button onclick="document.getElementById('out').textContent = 'Hello ' + n.value + ' ' + s.value">Greet</button>
<p id="out"></p>`;

describe.skipIf(!chrome)('WebTools with this computer’s Chrome', () => {
  // One Chrome launch for the file: the page is opened once and every test reads or drives it.
  let folder: string;
  let browsers: FloorBrowsers;
  let tools: Map<string, OfficeTool>;
  /** What the person was asked, and what the page does while they read it. */
  let asked: { title: string; detail: string; live: LiveAction | undefined }[] = [];
  let whileAsked: (() => Promise<unknown>) | undefined;
  /** The titles the person says no to. */
  let refusing: RegExp | undefined;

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

  const call = async (name: string, input: unknown = {}) => {
    const reply = await tools.get(name)?.call({ taskId: 'task-1' }, input);
    return reply?.isError ? `ERROR ${reply.text}` : reply;
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), 'xpo-web-tools-'));
    browsers = new FloorBrowsers(
      new InMemoryRepository<Floor>([aFloor()]),
      new ChromeBrowserEngines(
        new ChromeLocations(),
        new ChromeProcess(new ProfileHolders(new NodeProcesses())),
        new CdpSockets(),
        new QuietRemover(),
        new CdpFields(),
        listeningOffice(),
      ),
      new RecordingEvents(),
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
        new Countdowns(),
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

  afterAll(async () => {
    await browsers.shutdown();
    rmSync(folder, { recursive: true, force: true });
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

  describe('with the real Radix parts', () => {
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

  it.each<[string, number, string]>([
    ['a countdown a second on', 1, 'Resend 00:58'],
    ['a time of day', 2, 'Resend 00:08'],
  ])('asks about %s %i time(s)', async (_case, cards, after) => {
    // Arrange
    await show('<button id="b">Resend 00:59</button>');
    const ref = await refOf('Resend');
    whileAsked = change(`b.textContent = '${after}'`);

    // Act
    await call('web_click', { ref });

    // Assert
    expect(asked).toHaveLength(cards);
  });

  it('pictures the page', async () => {
    // Act
    const picture = await call('web_screenshot');

    // Assert
    expect(picture).toMatchObject({ image: expect.stringMatching(/^iVBOR/) });
  });
});
