import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { BrowserFailure } from '../../domain/models/browser/failures/BrowserFailure';
import { ExportFailure } from '../../domain/models/design/failures/ExportFailure';
import type { DeckRenderer, PageSize } from '../../domain/ports/DeckRenderer';
import { type CdpConnection, connectTo } from './CdpConnection';
import { type ChromeLaunch, launchChrome } from './ChromeProcess';

type Connection = Pick<CdpConnection, 'send' | 'on' | 'close'>;

/** Where the pages go for Chrome to open them, as files: a deck can be too big for an address. */
export type Scratch = {
  make(): Promise<string>;
  write(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
};

const SCRATCH: Scratch = {
  make: () => mkdtemp(join(tmpdir(), 'cubo-deck-')),
  write: (path, text) => writeFile(path, text, 'utf8'),
  remove: (path) => rm(path, { recursive: true, force: true }),
};

export type ChromeDeckRendererOptions = {
  readonly chromePath: () => string | undefined;
  readonly launch?: (path: string, profileDir: string) => Promise<Result<ChromeLaunch, BrowserFailure>>;
  readonly connect?: (endpoint: string) => Promise<Result<Connection, BrowserFailure>>;
  readonly scratch?: Scratch;
  /** How long a page may take to load before it is drawn as it is. */
  readonly loadTimeoutMs?: number;
  /** How long a loaded page's scripts get to draw it. */
  readonly settleMs?: number;
};

export const NO_CHROME =
  'Making a PDF or a slides file needs Chrome, Chromium or Edge on this computer. The web page export needs none.';

/** An open page of the headless Chrome: opens a document and calls the DevTools protocol on it. */
type Page = {
  open(document: string): Promise<Result<void, ExportFailure>>;
  call(method: string, params?: Record<string, unknown>): Promise<Result<Record<string, unknown>, ExportFailure>>;
};

const bytesOf = (data: unknown): Uint8Array => Buffer.from(typeof data === 'string' ? data : '', 'base64');

const exportFailure = (failure: { readonly message: string }) => new ExportFailure(failure.message);

/**
 * Draws a deck's pages in a headless Chrome of its own, one export at a time: prints a document to a PDF, or takes a
 * picture of each page. Chrome starts for each export and stops after it.
 */
export class ChromeDeckRenderer implements DeckRenderer {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly launch: NonNullable<ChromeDeckRendererOptions['launch']>;
  private readonly connect: NonNullable<ChromeDeckRendererOptions['connect']>;
  private readonly scratch: Scratch;
  private readonly loadTimeoutMs: number;
  private readonly settleMs: number;

  constructor(
    private readonly profileDir: string,
    private readonly options: ChromeDeckRendererOptions,
  ) {
    this.launch = options.launch ?? launchChrome;
    this.connect = options.connect ?? connectTo;
    this.scratch = options.scratch ?? SCRATCH;
    this.loadTimeoutMs = options.loadTimeoutMs ?? 10_000;
    this.settleMs = options.settleMs ?? 400;
  }

  pdf(document: string, size: PageSize): Promise<Result<Uint8Array, ExportFailure>> {
    return this.inPage(size, async (page) => {
      const [, failed] = await page.open(document);
      if (failed) return Fail(failed);
      const [printed, failure] = await page.call('Page.printToPDF', { printBackground: true, preferCSSPageSize: true });
      return failure ? Fail(failure) : Ok(bytesOf(printed.data));
    });
  }

  pictures(pages: readonly string[], size: PageSize): Promise<Result<Uint8Array[], ExportFailure>> {
    return this.inPage(size, async (page) => {
      const pictures: Uint8Array[] = [];
      for (const document of pages) {
        const [, failed] = await page.open(document);
        if (failed) return Fail(failed);
        const [shot, failure] = await page.call('Page.captureScreenshot', { format: 'png' });
        if (failure) return Fail(failure);
        pictures.push(bytesOf(shot.data));
      }
      return Ok(pictures);
    });
  }

  private inPage<T>(
    size: PageSize,
    draw: (page: Page) => Promise<Result<T, ExportFailure>>,
  ): Promise<Result<T, ExportFailure>> {
    const next = this.queue.then(() => this.withChrome(size, draw));
    this.queue = next;
    return next;
  }

  private async withChrome<T>(
    size: PageSize,
    draw: (page: Page) => Promise<Result<T, ExportFailure>>,
  ): Promise<Result<T, ExportFailure>> {
    const path = this.options.chromePath();
    if (!path) return Fail(new ExportFailure(NO_CHROME));
    const [chrome, notStarted] = await this.launch(path, this.profileDir);
    if (notStarted) return Fail(exportFailure(notStarted));
    const [connection, unreachable] = await this.connect(chrome.endpoint);
    if (unreachable) {
      chrome.stop();
      return Fail(exportFailure(unreachable));
    }
    const folder = await this.scratch.make();
    try {
      const [page, failure] = await this.openPage(connection, folder, size);
      return failure ? Fail(failure) : await draw(page);
    } finally {
      connection.close();
      chrome.stop();
      await this.scratch.remove(folder);
    }
  }

  private async openPage(connection: Connection, folder: string, size: PageSize): Promise<Result<Page, ExportFailure>> {
    const [target, noTarget] = await connection.send('Target.createTarget', { url: 'about:blank' });
    if (noTarget) return Fail(exportFailure(noTarget));
    const [attached, notAttached] = await connection.send('Target.attachToTarget', {
      targetId: target.targetId,
      flatten: true,
    });
    if (notAttached) return Fail(exportFailure(notAttached));
    const session = typeof attached.sessionId === 'string' ? attached.sessionId : '';
    const call: Page['call'] = async (method, params = {}) => {
      const [answer, failure] = await connection.send(method, params, session);
      return failure ? Fail(exportFailure(failure)) : Ok(answer);
    };
    for (const [method, params] of [
      ['Page.enable', {}],
      ['Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false }],
    ] as const) {
      const [, failure] = await call(method, params);
      if (failure) return Fail(failure);
    }
    let opened = 0;
    const open = async (document: string): Promise<Result<void, ExportFailure>> => {
      opened += 1;
      const file = join(folder, `page-${opened}.html`);
      await this.scratch.write(file, document);
      const loaded = this.loaded(connection, session);
      const [, failure] = await call('Page.navigate', { url: pathToFileURL(file).href });
      if (failure) return Fail(failure);
      await loaded;
      await new Promise((resolve) => setTimeout(resolve, this.settleMs));
      return Ok(undefined);
    };
    return Ok({ open, call });
  }

  /** Waits for the page to load, or for the time it gets to. */
  private loaded(connection: Connection, session: string): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        stop();
        resolve();
      };
      const timer = setTimeout(done, this.loadTimeoutMs);
      const stop = connection.on((event) => {
        if (event.method === 'Page.loadEventFired' && event.sessionId === session) done();
      });
    });
  }
}
