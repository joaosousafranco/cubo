import { existsSync } from 'node:fs';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { BrowserFrame, BrowserInput } from '../../domain/models/browser/Browser';
import { BrowserFailure } from '../../domain/models/browser/failures/BrowserFailure';
import type { BrowserEngine, BrowserEngines, BrowserPage, BrowserPageEvents } from '../../domain/ports/BrowserEngines';
import { removeQuietly } from '../system/RemoveQuietly';
import { CdpConnection, type CdpEvent, type CdpSocket, openSocket } from './CdpConnection';
import { type Fields, list, number, record, text } from './CdpFields';
import { findChrome } from './ChromeLocations';
import { type ChromeLaunch, launchChrome } from './ChromeProcess';

const BUTTONS = { none: 0, left: 1, right: 2, middle: 4 } as const;

const done = (result: Result<Fields, BrowserFailure>): Result<void, BrowserFailure> => {
  const [, failure] = result;
  return failure ? Fail(failure) : Ok(undefined);
};

/** One page of Chrome, reached on its own DevTools session. */
class ChromePage implements BrowserPage {
  private onFrame: ((frame: BrowserFrame) => void) | undefined;
  closing = false;

  constructor(
    private readonly cdp: CdpConnection,
    readonly id: string,
    private readonly sessionId: string,
  ) {}

  private send(method: string, params: Fields = {}): Promise<Result<Fields, BrowserFailure>> {
    return this.cdp.send(method, params, this.sessionId);
  }

  async navigate(url: string): Promise<Result<void, BrowserFailure>> {
    const [result, failure] = await this.send('Page.navigate', { url });
    if (failure) return Fail(failure);
    const error = text(result, 'errorText');
    return error ? Fail(new BrowserFailure(`${url}: ${error}`)) : Ok(undefined);
  }

  back(): Promise<Result<void, BrowserFailure>> {
    return this.history(-1);
  }

  forward(): Promise<Result<void, BrowserFailure>> {
    return this.history(1);
  }

  async reload(): Promise<Result<void, BrowserFailure>> {
    return done(await this.send('Page.reload'));
  }

  async watch(
    width: number,
    height: number,
    onFrame: (frame: BrowserFrame) => void,
  ): Promise<Result<void, BrowserFailure>> {
    this.onFrame = onFrame;
    const size = { width: Math.round(width), height: Math.round(height) };
    const [, metricsFailure] = await this.send('Emulation.setDeviceMetricsOverride', {
      ...size,
      deviceScaleFactor: 1,
      mobile: false,
    });
    if (metricsFailure) return Fail(metricsFailure);
    return done(
      await this.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 70,
        maxWidth: size.width,
        maxHeight: size.height,
        everyNthFrame: 1,
      }),
    );
  }

  async unwatch(): Promise<void> {
    this.onFrame = undefined;
    await this.send('Page.stopScreencast');
  }

  async input(input: BrowserInput): Promise<Result<void, BrowserFailure>> {
    switch (input.kind) {
      case 'mouse':
        return done(
          await this.send('Input.dispatchMouseEvent', {
            type: input.type,
            x: input.x,
            y: input.y,
            button: input.button,
            buttons: input.type === 'mouseReleased' ? 0 : BUTTONS[input.button],
            clickCount: input.clickCount,
            modifiers: input.modifiers,
          }),
        );
      case 'wheel':
        return done(
          await this.send('Input.dispatchMouseEvent', {
            type: 'mouseWheel',
            x: input.x,
            y: input.y,
            deltaX: input.deltaX,
            deltaY: input.deltaY,
            modifiers: input.modifiers,
          }),
        );
      case 'key':
        return done(
          await this.send('Input.dispatchKeyEvent', {
            type: input.type === 'keyUp' ? 'keyUp' : input.text ? 'keyDown' : 'rawKeyDown',
            key: input.key,
            code: input.code,
            windowsVirtualKeyCode: input.keyCode,
            nativeVirtualKeyCode: input.keyCode,
            modifiers: input.modifiers,
            ...(input.text && input.type === 'keyDown' ? { text: input.text, unmodifiedText: input.text } : {}),
          }),
        );
      case 'text':
        return done(await this.send('Input.insertText', { text: input.text }));
    }
  }

  async evaluate(expression: string): Promise<Result<unknown, BrowserFailure>> {
    const [result, failure] = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (failure) return Fail(failure);
    const exception = record(result, 'exceptionDetails');
    if (Object.keys(exception).length > 0) {
      const description = text(record(exception, 'exception'), 'description') || text(exception, 'text');
      return Fail(new BrowserFailure(description || 'The script failed.'));
    }
    return Ok(record(result, 'result').value);
  }

  async screenshot(): Promise<Result<string, BrowserFailure>> {
    const [result, failure] = await this.send('Page.captureScreenshot', { format: 'png' });
    return failure ? Fail(failure) : Ok(text(result, 'data'));
  }

  async close(): Promise<void> {
    this.closing = true;
    await this.cdp.send('Target.closeTarget', { targetId: this.id });
  }

  sessionIdIs(sessionId: string | undefined): boolean {
    return this.sessionId === sessionId;
  }

  /** A picture from the screencast: acknowledged so the next one comes, and passed on while someone watches. */
  framed(params: Fields): void {
    void this.send('Page.screencastFrameAck', { sessionId: params.sessionId });
    const metadata = record(params, 'metadata');
    this.onFrame?.({
      data: text(params, 'data'),
      width: number(metadata, 'deviceWidth'),
      height: number(metadata, 'deviceHeight'),
    });
  }

  private async history(step: -1 | 1): Promise<Result<void, BrowserFailure>> {
    const [history, failure] = await this.send('Page.getNavigationHistory');
    if (failure) return Fail(failure);
    const entry = list(history, 'entries')[number(history, 'currentIndex') + step];
    return entry ? done(await this.send('Page.navigateToHistoryEntry', { entryId: entry.id })) : Ok(undefined);
  }
}

/**
 * One Chrome, over one DevTools connection, with a session per page: one the office started, or one that runs already and
 * that it only follows (`followed`), every page of it, without closing it.
 */
class ChromeEngine implements BrowserEngine {
  private readonly pages = new Map<string, ChromePage>();
  private closing = false;

  constructor(
    private readonly cdp: CdpConnection,
    private readonly chrome: ChromeLaunch,
    private readonly events: BrowserPageEvents,
    private readonly followed = false,
  ) {
    cdp.on((event) => void this.received(event));
    cdp.onClose(() => {
      chrome.stop();
      if (!this.closing) events.ended();
    });
  }

  /** Follows the browser's pages: those of a followed one are shown; the blank one a started Chrome opens is closed. */
  async start(): Promise<Result<void, BrowserFailure>> {
    const [, failure] = await this.cdp.send('Target.setDiscoverTargets', { discover: true });
    if (failure) return Fail(failure);
    const [targets] = await this.cdp.send('Target.getTargets');
    for (const target of list(targets ?? {}, 'targetInfos').filter((info) => text(info, 'type') === 'page')) {
      if (this.followed) await this.show(target);
      else await this.cdp.send('Target.closeTarget', { targetId: text(target, 'targetId') });
    }
    return Ok(undefined);
  }

  async newPage(url: string): Promise<Result<BrowserPage, BrowserFailure>> {
    const [created, failure] = await this.cdp.send('Target.createTarget', { url });
    if (failure) return Fail(failure);
    return this.attach(text(created, 'targetId'));
  }

  /** Closes the browser; one the office started has ended, and let go of its profile, once this resolves. */
  async close(): Promise<void> {
    this.closing = true;
    if (this.followed) {
      this.cdp.close();
      return;
    }
    await this.cdp.send('Browser.close');
    this.cdp.close();
    this.chrome.stop();
    await this.chrome.exited;
  }

  /** A page of a followed browser, shown once. */
  private async show(info: Fields): Promise<void> {
    const targetId = text(info, 'targetId');
    if (this.pages.has(targetId)) return;
    const [page] = await this.attach(targetId);
    if (page) this.events.opened(page, undefined, { title: text(info, 'title'), url: text(info, 'url') });
  }

  private async attach(targetId: string): Promise<Result<ChromePage, BrowserFailure>> {
    const [attached, failure] = await this.cdp.send('Target.attachToTarget', { targetId, flatten: true });
    if (failure) return Fail(failure);
    const page = new ChromePage(this.cdp, targetId, text(attached, 'sessionId'));
    this.pages.set(targetId, page);
    await this.cdp.send('Page.enable', {}, text(attached, 'sessionId'));
    return Ok(page);
  }

  private async received({ method, params, sessionId }: CdpEvent): Promise<void> {
    if (method === 'Page.screencastFrame') {
      [...this.pages.values()].find((page) => page.sessionIdIs(sessionId))?.framed(params);
      return;
    }
    const info = record(params, 'targetInfo');
    const targetId = text(info, 'targetId') || text(params, 'targetId');
    const page = this.pages.get(targetId);
    if (method === 'Target.targetInfoChanged' && page) {
      this.events.changed(page, { title: text(info, 'title'), url: text(info, 'url') });
    } else if (method === 'Target.targetCreated' && text(info, 'type') === 'page' && this.followed) {
      await this.show(info);
    } else if (method === 'Target.targetCreated' && text(info, 'type') === 'page' && text(info, 'openerId')) {
      const [popup] = await this.attach(targetId);
      if (popup) {
        const opener = this.pages.get(text(info, 'openerId'));
        this.events.opened(popup, opener, { title: text(info, 'title'), url: text(info, 'url') });
      }
    } else if (method === 'Target.targetDestroyed' && page) {
      this.pages.delete(targetId);
      if (!page.closing) this.events.closed(page);
    }
  }
}

export type ChromeEngineOptions = {
  readonly chromePath?: () => string | undefined;
  readonly launch?: (path: string, profileDir: string) => Promise<Result<ChromeLaunch, BrowserFailure>>;
  readonly connect?: (endpoint: string) => Promise<Result<CdpSocket, BrowserFailure>>;
  readonly remove?: (path: string) => Promise<void>;
};

/** A browser the office follows but did not start: nothing of it to stop. */
const followedChrome = (endpoint: string): ChromeLaunch => ({
  endpoint,
  exited: new Promise(() => {}),
  stop: () => {},
});

/** Headless Chrome browsers through the DevTools protocol, each with a profile of its own. */
export class ChromeBrowserEngines implements BrowserEngines {
  private readonly chromePath: () => string | undefined;
  private readonly launchChrome: (path: string, profileDir: string) => Promise<Result<ChromeLaunch, BrowserFailure>>;
  private readonly openSocket: (endpoint: string) => Promise<Result<CdpSocket, BrowserFailure>>;
  private readonly remove: (path: string) => Promise<void>;

  constructor({
    chromePath = () => findChrome(process.platform, process.env, existsSync),
    launch = (path, profileDir) => launchChrome(path, profileDir),
    connect = (endpoint) => openSocket(endpoint),
    remove = removeQuietly,
  }: ChromeEngineOptions = {}) {
    this.chromePath = chromePath;
    this.launchChrome = launch;
    this.openSocket = connect;
    this.remove = remove;
  }

  async launch(profileDir: string, events: BrowserPageEvents): Promise<Result<BrowserEngine, BrowserFailure>> {
    const path = this.chromePath();
    if (!path) {
      return Fail(
        new BrowserFailure('Chrome is not installed: install Google Chrome or Chromium, or set CUBO_CHROME.'),
      );
    }
    const [chrome, launchFailure] = await this.launchChrome(path, profileDir);
    if (launchFailure) return Fail(launchFailure);
    const [socket, connectFailure] = await this.openSocket(chrome.endpoint);
    if (connectFailure) {
      chrome.stop();
      return Fail(connectFailure);
    }
    const engine = new ChromeEngine(new CdpConnection(socket), chrome, events);
    const [, startFailure] = await engine.start();
    if (startFailure) {
      await engine.close();
      return Fail(startFailure);
    }
    return Ok(engine);
  }

  async connect(endpoint: string, events: BrowserPageEvents): Promise<Result<BrowserEngine, BrowserFailure>> {
    const [socket, failure] = await this.openSocket(endpoint);
    if (failure) return Fail(failure);
    const engine = new ChromeEngine(new CdpConnection(socket), followedChrome(endpoint), events, true);
    const [, startFailure] = await engine.start();
    if (startFailure) {
      await engine.close();
      return Fail(startFailure);
    }
    return Ok(engine);
  }

  forget(profileDir: string): Promise<void> {
    return this.remove(profileDir);
  }
}
