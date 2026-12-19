import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../../app/office-data-folder/OfficeDataFolder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  Browser,
  type BrowserFrame,
  type BrowserInput,
  type BrowserOpener,
  type BrowserSource,
  type BrowserTab,
} from '../../models/Browser';
import type { BrowserFailure } from '../../models/BrowserFailure';
import { BrowserTabNotFoundFailure } from '../../models/BrowserTabNotFoundFailure';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type BrowserEngine,
  BrowserEngines,
  type BrowserPage,
  type BrowserPageEvents,
} from '../../ports/BrowserEngines';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
import { FrameThrottle } from '../frame-throttle/FrameThrottle';

/** The least time between two pictures of a page: about ten a second. */
export const FRAME_INTERVAL_MS = 100;

/** An open tab: its page, how many panes watch it, and the browser it is in (its floor's, or a followed one's key). */
type Open = {
  tab: BrowserTab;
  readonly page: BrowserPage;
  watching: number;
  readonly browser: string;
};

/** A browser that runs already, an agent's Playwright one, whose pages the floor's browser shows. */
type Followed = {
  readonly floorId: string;
  readonly engine: Promise<Result<BrowserEngine, BrowserFailure>>;
};

type TabFailure = BrowserTabNotFoundFailure | BrowserFailure;

/**
 * Each floor's browser: one headless Chrome with a profile of its own, so sign-ins last, and its tabs, which the user
 * watches live in the dock and the floor's agents use. A floor that closes takes its browser and profile with it.
 */
@Injectable()
export class FloorBrowsers {
  private readonly engines = new Map<string, Promise<Result<BrowserEngine, BrowserFailure>>>();
  private readonly open = new Map<string, Open>();
  private readonly followed = new Map<string, Followed>();
  private readonly throttle: FrameThrottle;

  constructor(
    private readonly floors: FloorsRepository,
    private readonly browsers: BrowserEngines,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly dataFolder: OfficeDataFolder,
    private readonly browser: Browser,
  ) {
    this.throttle = new FrameThrottle(
      FRAME_INTERVAL_MS,
      () => this.now(),
      (tabId, frame) => this.events.publish({ type: 'browser.frame', tabId, frame }),
    );
  }

  /** The open tabs, oldest first; only a floor's when it is named. */
  list(floorId?: string): readonly BrowserTab[] {
    return [...this.open.values()]
      .map(({ tab }) => tab)
      .filter((tab) => !floorId || tab.floorId === floorId);
  }

  numbered(floorId: string, number: number): BrowserTab | undefined {
    return this.list(floorId).find((tab) => tab.number === number);
  }

  /** A new tab on the floor's browser, which starts when its first tab opens. */
  async start(
    floorId: string,
    openedBy: BrowserOpener,
    typed = '',
  ): Promise<Result<BrowserTab, FloorNotFoundFailure | StorageFailure | BrowserFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    if (!floor) return Fail(new FloorNotFoundFailure(floorId));
    const [engine, engineFailure] = await this.engineFor(floorId);
    if (engineFailure) return Fail(engineFailure);
    const url = this.browser.addressOf(typed);
    const [page, pageFailure] = await engine.newPage(url);
    if (pageFailure) return Fail(pageFailure);
    return Ok(this.added(floorId, floorId, page, openedBy, { title: url, url }));
  }

  /**
   * Shows the pages of a browser that runs already, as an agent's Playwright browser or a run of the project's tests
   * does, as tabs of the floor's browser, tagged with the agent: those it has, and those it opens until it ends or is let
   * go of. `key` names it, to let go of it later; following again under one key lets go of the one before.
   */
  async follow(
    floorId: string,
    key: string,
    endpoint: string,
    openedBy: BrowserOpener,
    from: BrowserSource,
  ): Promise<Result<void, BrowserFailure>> {
    await this.release(key);
    const engine = this.browsers.connect(endpoint, {
      ...this.pageEvents(key),
      opened: (page, _opener, info) => this.added(floorId, key, page, openedBy, info, from),
      ended: () => {
        if (this.followed.get(key)?.engine !== engine) return;
        this.followed.delete(key);
        this.removeTabsOf(key);
      },
    });
    this.followed.set(key, { floorId, engine });
    const [, failure] = await engine;
    if (failure && this.followed.get(key)?.engine === engine) this.followed.delete(key);
    return failure ? Fail(failure) : Ok(undefined);
  }

  /** Lets go of a followed browser: its tabs go; the browser itself goes on. */
  async release(key: string): Promise<void> {
    const followed = this.followed.get(key);
    if (!followed) return;
    this.followed.delete(key);
    this.removeTabsOf(key);
    const [engine] = await followed.engine;
    await engine?.close();
  }

  navigate(tabId: string, typed: string): Promise<Result<void, TabFailure>> {
    return this.onPage(tabId, (page) => page.navigate(this.browser.addressOf(typed)));
  }

  back(tabId: string): Promise<Result<void, TabFailure>> {
    return this.onPage(tabId, (page) => page.back());
  }

  forward(tabId: string): Promise<Result<void, TabFailure>> {
    return this.onPage(tabId, (page) => page.forward());
  }

  reload(tabId: string): Promise<Result<void, TabFailure>> {
    return this.onPage(tabId, (page) => page.reload());
  }

  input(tabId: string, input: BrowserInput): Promise<Result<void, TabFailure>> {
    return this.onPage(tabId, (page) => page.input(input));
  }

  evaluate(tabId: string, expression: string): Promise<Result<unknown, TabFailure>> {
    return this.onPage(tabId, (page) => page.evaluate(expression));
  }

  screenshot(tabId: string): Promise<Result<string, TabFailure>> {
    return this.onPage(tabId, (page) => page.screenshot());
  }

  /** Starts sending pictures of the tab, sized to the pane showing it; each pane that watches stops on its own. */
  async watch(tabId: string, width: number, height: number): Promise<Result<void, TabFailure>> {
    const entry = this.open.get(tabId);
    if (!entry) return Fail(new BrowserTabNotFoundFailure(tabId));
    entry.watching += 1;
    return entry.page.watch(width, height, (frame) => this.framed(tabId, frame));
  }

  async unwatch(tabId: string): Promise<Result<void, BrowserTabNotFoundFailure>> {
    const entry = this.open.get(tabId);
    if (!entry) return Fail(new BrowserTabNotFoundFailure(tabId));
    entry.watching = Math.max(0, entry.watching - 1);
    if (entry.watching === 0) {
      this.dropGate(tabId);
      await entry.page.unwatch();
    }
    return Ok(undefined);
  }

  async close(tabId: string): Promise<Result<void, BrowserTabNotFoundFailure>> {
    const entry = this.open.get(tabId);
    if (!entry) return Fail(new BrowserTabNotFoundFailure(tabId));
    this.removed(tabId);
    await entry.page.close();
    return Ok(undefined);
  }

  /** A floor that closes takes its browser, and the browser's profile, with it. */
  async closeFloor(floorId: string): Promise<void> {
    for (const [key, followed] of [...this.followed])
      if (followed.floorId === floorId) await this.release(key);
    for (const tab of this.list(floorId)) this.removed(tab.id);
    const engine = this.engines.get(floorId);
    this.engines.delete(floorId);
    const [running] = engine ? await engine : [undefined];
    await running?.close();
    await this.browsers.forget(this.profileOf(floorId));
  }

  async shutdown(): Promise<void> {
    for (const key of [...this.followed.keys()]) await this.release(key);
    this.throttle.clear();
    this.open.clear();
    const engines = [...this.engines.values()];
    this.engines.clear();
    for (const engine of engines) {
      const [running] = await engine;
      await running?.close();
    }
  }

  private engineFor(floorId: string): Promise<Result<BrowserEngine, BrowserFailure>> {
    const running = this.engines.get(floorId);
    if (running) return running;
    const launching = this.browsers.launch(this.profileOf(floorId), {
      ...this.pageEvents(floorId),
      opened: (page, opener, info) => {
        const from = opener ? this.tabOf(floorId, opener) : undefined;
        this.added(floorId, floorId, page, from?.tab.openedBy ?? { kind: 'you' }, info);
      },
      ended: () => {
        this.engines.delete(floorId);
        this.removeTabsOf(floorId);
      },
    });
    this.engines.set(floorId, launching);
    void launching.then(([, failure]) => {
      if (failure && this.engines.get(floorId) === launching) this.engines.delete(floorId);
    });
    return launching;
  }

  /** The tab of a page of one browser: pages of two browsers may share an id. */
  private tabOf(browser: string, page: BrowserPage): Open | undefined {
    return [...this.open.values()].find(
      (entry) => entry.browser === browser && entry.page.id === page.id,
    );
  }

  /** What a browser's pages tell, for the tabs of that browser. */
  private pageEvents(browser: string): Pick<BrowserPageEvents, 'changed' | 'closed'> {
    return {
      changed: (page, info) => {
        const entry = this.tabOf(browser, page);
        if (!entry || (entry.tab.title === info.title && entry.tab.url === info.url)) return;
        entry.tab = { ...entry.tab, title: info.title || info.url, url: info.url };
        this.events.publish({ type: 'office.changed' });
      },
      closed: (page) => {
        const entry = this.tabOf(browser, page);
        if (entry) this.removed(entry.tab.id);
      },
    };
  }

  private removeTabsOf(browser: string): void {
    for (const [tabId, entry] of [...this.open]) if (entry.browser === browser) this.removed(tabId);
  }

  private added(
    floorId: string,
    browser: string,
    page: BrowserPage,
    openedBy: BrowserOpener,
    info: { readonly title: string; readonly url: string },
    from?: BrowserSource,
  ): BrowserTab {
    const numbers = this.list(floorId).map((tab) => tab.number);
    const tab: BrowserTab = {
      id: this.ids.newId('web'),
      floorId,
      number: Math.max(0, ...numbers) + 1,
      title: info.title || info.url,
      url: info.url,
      openedBy,
      ...(from ? { from } : {}),
      createdAt: this.clock.now(),
    };
    this.open.set(tab.id, { tab, page, watching: 0, browser });
    this.events.publish({ type: 'office.changed' });
    return tab;
  }

  private removed(tabId: string): void {
    this.dropGate(tabId);
    this.open.delete(tabId);
    this.events.publish({ type: 'office.changed' });
  }

  private async onPage<T>(
    tabId: string,
    act: (page: BrowserPage) => Promise<Result<T, BrowserFailure>>,
  ): Promise<Result<T, TabFailure>> {
    const entry = this.open.get(tabId);
    return entry ? act(entry.page) : Fail(new BrowserTabNotFoundFailure(tabId));
  }

  private framed(tabId: string, frame: BrowserFrame): void {
    if (this.open.has(tabId)) this.throttle.push(tabId, frame);
  }

  private dropGate(tabId: string): void {
    this.throttle.drop(tabId);
  }

  /** The time pictures are spaced by. */
  protected now(): number {
    return Date.now();
  }

  /** The floor's browser profile, where its sign-ins last. */
  private profileOf(floorId: string): string {
    return this.dataFolder.floorPath(floorId, 'browser');
  }
}
