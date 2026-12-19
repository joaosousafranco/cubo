import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { ExportFailure } from '../../domain/models/ExportFailure';
import type { DeckRenderer, PageSize } from '../../domain/ports/DeckRenderer';
import type { CdpConnection } from '../cdp-connection/CdpConnection';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CdpSockets } from '../cdp-sockets/CdpSockets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ChromeLocations } from '../chrome-locations/ChromeLocations';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ChromeProcess } from '../chrome-process/ChromeProcess';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DeckScratch } from '../deck-scratch/DeckScratch';

/** How long a page may take to load before it is drawn as it is. */
const LOAD_TIMEOUT_MS = 10_000;

/** How long a loaded page's scripts get to draw it. */
const SETTLE_MS = 400;

export const NO_CHROME =
  'Making a PDF or a slides file needs Chrome, Chromium or Edge on this computer. The web page export needs none.';

/** An open page of the headless Chrome: opens a document and calls the DevTools protocol on it. */
type Page = {
  open(document: string): Promise<Result<void, ExportFailure>>;
  call(
    method: string,
    params?: Record<string, unknown>,
  ): Promise<Result<Record<string, unknown>, ExportFailure>>;
};

/**
 * Draws a deck's pages in a headless Chrome of its own, one export at a time: prints a document to a PDF, or takes a
 * picture of each page. Chrome starts for each export and stops after it.
 */
@Injectable()
export class ChromeDeckRenderer implements DeckRenderer {
  protected readonly loadTimeoutMs: number = LOAD_TIMEOUT_MS;
  protected readonly settleMs: number = SETTLE_MS;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly profileDir: string;

  constructor(
    folder: OfficeDataFolder,
    private readonly locations: ChromeLocations,
    private readonly chrome: ChromeProcess,
    private readonly sockets: CdpSockets,
    private readonly scratch: DeckScratch,
  ) {
    this.profileDir = folder.globalPath('deck-export');
  }

  pdf(document: string, size: PageSize): Promise<Result<Uint8Array, ExportFailure>> {
    return this.inPage(size, async (page) => {
      const [, failed] = await page.open(document);
      if (failed) return Fail(failed);
      const [printed, failure] = await page.call('Page.printToPDF', {
        printBackground: true,
        preferCSSPageSize: true,
      });
      return failure ? Fail(failure) : Ok(this.bytesOf(printed.data));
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
        pictures.push(this.bytesOf(shot.data));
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
    const path = this.locations.find();
    if (!path) return Fail(new ExportFailure(NO_CHROME));
    const [chrome, notStarted] = await this.chrome.launch(path, this.profileDir);
    if (notStarted) return Fail(this.exportFailure(notStarted));
    const [connection, unreachable] = await this.sockets.connect(chrome.endpoint);
    if (unreachable) {
      chrome.stop();
      return Fail(this.exportFailure(unreachable));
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

  private async openPage(
    connection: CdpConnection,
    folder: string,
    size: PageSize,
  ): Promise<Result<Page, ExportFailure>> {
    const [target, noTarget] = await connection.send('Target.createTarget', { url: 'about:blank' });
    if (noTarget) return Fail(this.exportFailure(noTarget));
    const [attached, notAttached] = await connection.send('Target.attachToTarget', {
      targetId: target.targetId,
      flatten: true,
    });
    if (notAttached) return Fail(this.exportFailure(notAttached));
    const session = typeof attached.sessionId === 'string' ? attached.sessionId : '';
    const call: Page['call'] = async (method, params = {}) => {
      const [answer, failure] = await connection.send(method, params, session);
      return failure ? Fail(this.exportFailure(failure)) : Ok(answer);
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
  private loaded(connection: CdpConnection, session: string): Promise<void> {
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

  private bytesOf(data: unknown): Uint8Array {
    return Buffer.from(typeof data === 'string' ? data : '', 'base64');
  }

  private exportFailure(failure: { readonly message: string }): ExportFailure {
    return new ExportFailure(failure.message);
  }
}
