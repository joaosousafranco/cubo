import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { BrowserFailure } from '../../domain/models/BrowserFailure';
import type { CdpConnection, CdpEvent } from '../cdp-connection/CdpConnection';
import type { CdpSockets } from '../cdp-sockets/CdpSockets';
import type { ChromeLocations } from '../chrome-locations/ChromeLocations';
import type { ChromeLaunch, ChromeProcess } from '../chrome-process/ChromeProcess';
import { DeckScratch } from '../deck-scratch/DeckScratch';
import { ChromeDeckRenderer, NO_CHROME } from './ChromeDeckRenderer';

const SIZE = { width: 1280, height: 720 };
const PDF = Buffer.from('%PDF').toString('base64');
const PNG = Buffer.from('png').toString('base64');

/** Chrome's DevTools as the renderer sees them: answers each call, and loads a page it is sent to. */
class FakeChrome {
  readonly calls: { method: string; params: Record<string, unknown>; sessionId?: string }[] = [];
  readonly pages: string[] = [];
  closed = false;
  private readonly listeners = new Set<(event: CdpEvent) => void>();

  constructor(
    private readonly failing: string[] = [],
    private readonly loads = true,
  ) {}

  async send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<Result<Record<string, unknown>, BrowserFailure>> {
    this.calls.push({ method, params, ...(sessionId ? { sessionId } : {}) });
    if (this.failing.includes(method)) return Fail(new BrowserFailure(`${method} failed`));
    if (method === 'Page.navigate') {
      this.pages.push(
        await readFile(fileURLToPath(String(params.url)), 'utf8').catch(() => 'not written'),
      );
      if (this.loads) {
        setTimeout(() => {
          for (const listener of this.listeners)
            listener({ method: 'Page.frameNavigated', params: {} });
          for (const listener of this.listeners)
            listener({ method: 'Page.loadEventFired', params: {}, sessionId: 'other' });
          for (const listener of this.listeners)
            listener({ method: 'Page.loadEventFired', params: {}, sessionId: 'session-1' });
        }, 0);
      }
    }
    const answers: Record<string, Record<string, unknown>> = {
      'Target.createTarget': { targetId: 'target-1' },
      'Target.attachToTarget': { sessionId: 'session-1' },
      'Page.printToPDF': { data: PDF },
      'Page.captureScreenshot': { data: PNG },
    };
    return Ok(answers[method] ?? {});
  }

  on(listener: (event: CdpEvent) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close() {
    this.closed = true;
  }

  /** This Chrome as the renderer's DevTools connection. */
  connection(): CdpConnection {
    return mock<CdpConnection>({
      send: (method: string, params?: Record<string, unknown>, sessionId?: string) =>
        this.send(method, params, sessionId),
      on: (listener: (event: CdpEvent) => void) => this.on(listener),
      close: () => this.close(),
    });
  }
}

type Overrides = {
  readonly chromePath?: () => string | undefined;
  readonly launch?: (
    path: string,
    profileDir: string,
  ) => Promise<Result<ChromeLaunch, BrowserFailure>>;
  readonly connect?: (endpoint: string) => Promise<Result<CdpConnection, BrowserFailure>>;
  readonly scratch?: DeckScratch;
};

/** A renderer that waits only a little for pages. */
class QuickRenderer extends ChromeDeckRenderer {
  protected override readonly settleMs = 0;
  protected override readonly loadTimeoutMs = 50;
}

const DATA = mock<OfficeDataFolder>({
  globalPath: (...segments: string[]) => ['/profiles', 'global', ...segments].join('/'),
});

function setup(chrome = new FakeChrome(), overrides: Overrides = {}) {
  const stop = vi.fn();
  const launch = vi.fn(async (_path: string, _profileDir: string) =>
    Ok({ endpoint: 'ws://chrome', exited: Promise.resolve(), stop }),
  );
  const renderer = new QuickRenderer(
    DATA,
    mock<ChromeLocations>({ find: overrides.chromePath ?? (() => '/usr/bin/chrome') }),
    mock<ChromeProcess>({ launch: overrides.launch ?? launch }),
    mock<CdpSockets>({ connect: overrides.connect ?? (async () => Ok(chrome.connection())) }),
    overrides.scratch ?? new DeckScratch(),
  );
  return { renderer, chrome, launch, stop };
}

describe('ChromeDeckRenderer', () => {
  it('prints a document to a PDF at the page’s size in a Chrome it starts and stops', async () => {
    // Arrange
    const { renderer, chrome, launch, stop } = setup();

    // Act
    const [pdf] = await renderer.pdf('<p>Plan</p>', SIZE);

    // Assert
    expect({
      pdf: Buffer.from(pdf!).toString(),
      pages: chrome.pages,
      launched: launch.mock.calls,
      calls: chrome.calls.map((call) => [call.method, call.sessionId]),
      size: chrome.calls.find((call) => call.method === 'Emulation.setDeviceMetricsOverride')
        ?.params,
      ended: [chrome.closed, stop.mock.calls.length],
    }).toEqual({
      pdf: '%PDF',
      pages: ['<p>Plan</p>'],
      launched: [['/usr/bin/chrome', '/profiles/global/deck-export']],
      calls: [
        ['Target.createTarget', undefined],
        ['Target.attachToTarget', undefined],
        ['Page.enable', 'session-1'],
        ['Emulation.setDeviceMetricsOverride', 'session-1'],
        ['Page.navigate', 'session-1'],
        ['Page.printToPDF', 'session-1'],
      ],
      size: { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false },
      ended: [true, 1],
    });
  });

  it('takes a picture of each page, one export at a time', async () => {
    // Arrange
    const { renderer, chrome } = setup();

    // Act
    const [first, second] = await Promise.all([
      renderer.pictures(['<p>1</p>', '<p>2</p>'], SIZE),
      renderer.pictures(['<p>3</p>'], SIZE),
    ]);

    // Assert
    expect({
      first: first[0]?.map((picture) => Buffer.from(picture).toString()),
      second: second[0]?.length,
      pages: chrome.pages,
    }).toEqual({ first: ['png', 'png'], second: 1, pages: ['<p>1</p>', '<p>2</p>', '<p>3</p>'] });
  });

  it('draws a page that never says it loaded once its time is up', async () => {
    // Arrange
    const { renderer } = setup(new FakeChrome([], false));

    // Act
    const [pictures] = await renderer.pictures(['<p>slow</p>'], SIZE);

    // Assert
    expect(pictures?.length).toBe(1);
  });

  it('says Chrome is needed when the computer has none', async () => {
    // Arrange
    const { renderer, launch } = setup(new FakeChrome(), { chromePath: () => undefined });

    // Act
    const [, failure] = await renderer.pdf('<p>Plan</p>', SIZE);

    // Assert
    expect({ message: failure?.message, launched: launch.mock.calls.length }).toEqual({
      message: NO_CHROME,
      launched: 0,
    });
  });

  it('waits for pages as long as it is meant to by default', async () => {
    // Arrange
    const renderer = new ChromeDeckRenderer(
      DATA,
      mock<ChromeLocations>({ find: () => undefined }),
      mock<ChromeProcess>(),
      mock<CdpSockets>(),
      new DeckScratch(),
    );

    // Act
    const [, failure] = await renderer.pictures([], SIZE);

    // Assert
    expect(failure?.message).toBe(NO_CHROME);
  });

  it('fails when Chrome does not start', async () => {
    // Arrange
    const { renderer } = setup(new FakeChrome(), {
      launch: async () => Fail(new BrowserFailure('Chrome would not start: gone')),
    });

    // Act
    const [, failure] = await renderer.pdf('<p>Plan</p>', SIZE);

    // Assert
    expect(failure?.message).toBe('Chrome would not start: gone');
  });

  it('stops Chrome when it cannot be reached', async () => {
    // Arrange
    const { renderer, stop } = setup(new FakeChrome(), {
      connect: async () => Fail(new BrowserFailure('The browser could not be reached.')),
    });

    // Act
    const [, failure] = await renderer.pictures(['<p>1</p>'], SIZE);

    // Assert
    expect({ message: failure?.message, stopped: stop.mock.calls.length }).toEqual({
      message: 'The browser could not be reached.',
      stopped: 1,
    });
  });

  it.each([
    ['Target.createTarget', 'pdf'],
    ['Target.attachToTarget', 'pdf'],
    ['Page.enable', 'pdf'],
    ['Page.navigate', 'pdf'],
    ['Page.printToPDF', 'pdf'],
    ['Page.navigate', 'pictures'],
    ['Page.captureScreenshot', 'pictures'],
  ] as const)('fails when %s fails for a %s, and still stops Chrome', async (method, what) => {
    // Arrange
    const { renderer, chrome, stop } = setup(new FakeChrome([method]));

    // Act
    const [, failure] =
      what === 'pdf'
        ? await renderer.pdf('<p>Plan</p>', SIZE)
        : await renderer.pictures(['<p>1</p>'], SIZE);

    // Assert
    expect({ message: failure?.message, ended: [chrome.closed, stop.mock.calls.length] }).toEqual({
      message: `${method} failed`,
      ended: [true, 1],
    });
  });

  it('removes the pages it wrote for Chrome when it is done', async () => {
    // Arrange
    const scratch = mock<DeckScratch>({
      make: vi.fn(async () => '/scratch/deck'),
      write: vi.fn(async (_path: string, _text: string) => undefined),
      remove: vi.fn(async (_path: string) => undefined),
    });
    const chrome = new FakeChrome([], false);
    const { renderer } = setup(chrome, { scratch });

    // Act
    await renderer.pdf('<p>Plan</p>', SIZE);

    // Assert
    expect({
      written: vi.mocked(scratch.write).mock.calls,
      removed: vi.mocked(scratch.remove).mock.calls,
    }).toEqual({
      written: [[expect.stringMatching(/deck[\\/]page-1\.html$/), '<p>Plan</p>']],
      removed: [['/scratch/deck']],
    });
  });

  it('reads nothing from an answer without data', async () => {
    // Arrange
    const chrome = new FakeChrome();
    const send = chrome.send.bind(chrome);
    chrome.send = async (method, params, sessionId) =>
      method === 'Page.printToPDF' ? Ok({}) : send(method, params, sessionId);
    const { renderer } = setup(chrome);

    // Act
    const [pdf] = await renderer.pdf('<p>Plan</p>', SIZE);

    // Assert
    expect(pdf?.length).toBe(0);
  });

  it('opens the page on no session when Chrome names none', async () => {
    // Arrange
    const chrome = new FakeChrome([], false);
    const send = chrome.send.bind(chrome);
    chrome.send = async (method, params, sessionId) =>
      method === 'Target.attachToTarget' ? Ok({}) : send(method, params, sessionId);
    const { renderer } = setup(chrome);

    // Act
    await renderer.pdf('<p>Plan</p>', SIZE);

    // Assert
    expect(chrome.calls.find((call) => call.method === 'Page.enable')?.sessionId).toBeUndefined();
  });
});
