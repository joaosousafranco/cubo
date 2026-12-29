import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../../app/office-data-folder/OfficeDataFolder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  Browser,
  type BrowserInput,
  type BrowserOpener,
  type BrowserSource,
  type BrowserTab,
  type Framed,
  type FrameScripts,
  type FrameWatcher,
  type PageBeneath,
  type PageDialog,
  type PageFocus,
  type PageHold,
  type Unwatch,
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

/** An open tab: its page, the panes that watch it, and the browser it is in (its floor's, or a followed one's key). */
type Open = {
  tab: BrowserTab;
  readonly page: BrowserPage;
  readonly watchers: Set<FrameWatcher>;
  readonly browser: string;
  /** Ends when the tab's last hold is released; the next waits for it. */
  holding: Promise<void>;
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

  constructor(
    private readonly floors: FloorsRepository,
    private readonly browsers: BrowserEngines,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly dataFolder: OfficeDataFolder,
    private readonly browser: Browser,
  ) {}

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

  /**
   * Holds a tab's page as the scripts say, until released. One hold at a time: two would undo each other, so a second
   * waits for the first.
   */
  async hold(
    tabId: string,
    scripts: () => FrameScripts,
    said: (text: string) => void,
  ): Promise<Result<PageHold, TabFailure>> {
    const entry = this.open.get(tabId);
    if (!entry) return Fail(new BrowserTabNotFoundFailure(tabId));
    const before = entry.holding;
    // The next one waits from this moment, and is let through when this one is done.
    const done = await new Promise<() => void>((take) => {
      entry.holding = new Promise<void>((resolve) => take(resolve));
    });
    await before;
    const [held, failure] = await entry.page.hold(scripts(), said);
    if (failure) {
      done();
      return Fail(failure);
    }
    return Ok({
      release: async () => {
        await held.release();
        done();
      },
      intact: () => held.intact(),
    });
  }

  evaluate(tabId: string, expression: string): Promise<Result<unknown, TabFailure>> {
    return this.onPage(tabId, (page) => page.evaluate(expression));
  }

  inspect(tabId: string, expression: string): Promise<Result<unknown, TabFailure>> {
    return this.onPage(tabId, (page) => page.inspect(expression));
  }

  framedAddress(
    tabId: string,
    expression: string,
  ): Promise<Result<Framed | undefined, TabFailure>> {
    return this.onPage(tabId, (page) => page.framedAddress(expression));
  }

  focusSight(tabId: string, expression: string): Promise<Result<PageFocus, TabFailure>> {
    return this.onPage(tabId, (page) => page.focusSight(expression));
  }

  holdFocus(tabId: string): Promise<Result<void, TabFailure>> {
    return this.onPage(tabId, (page) => page.holdFocus());
  }

  beneath(tabId: string, x: number, y: number): Promise<Result<PageBeneath, TabFailure>> {
    return this.onPage(tabId, (page) => page.beneath(x, y));
  }

  /** The dialogs of a tab's page to tell of; none once the tab has gone. */
  takeDialogs(tabId: string): readonly PageDialog[] {
    return this.open.get(tabId)?.page.takeDialogs() ?? [];
  }

  screenshot(tabId: string): Promise<Result<string, TabFailure>> {
    return this.onPage(tabId, (page) => page.screenshot());
  }

  /**
   * Starts sending the watcher pictures of the tab, sized to the pane showing it (`scale` is the pane's pixel density);
   * the page is drawn at the newest size asked. The unwatch it gives stops this watcher; the last one stops the page's
   * pictures. The watcher is told when the tab goes.
   */
  async watch(
    tabId: string,
    width: number,
    height: number,
    scale: number,
    watcher: FrameWatcher,
  ): Promise<Result<Unwatch, TabFailure>> {
    const entry = this.open.get(tabId);
    if (!entry) return Fail(new BrowserTabNotFoundFailure(tabId));
    entry.watchers.add(watcher);
    const [, failure] = await entry.page.watch(width, height, scale, (frame) => {
      for (const each of [...entry.watchers]) each.frame(frame);
    });
    if (failure) {
      await this.unwatched(entry, watcher);
      return Fail(failure);
    }
    return Ok(() => this.unwatched(entry, watcher));
  }

  async close(tabId: string): Promise<Result<void, BrowserTabNotFoundFailure>> {
    const entry = this.open.get(tabId);
    if (!entry) return Fail(new BrowserTabNotFoundFailure(tabId));
    this.removed(entry);
    await entry.page.close();
    return Ok(undefined);
  }

  /** A floor that closes takes its browser, and the browser's profile, with it. */
  async closeFloor(floorId: string): Promise<void> {
    for (const [key, followed] of [...this.followed])
      if (followed.floorId === floorId) await this.release(key);
    for (const entry of [...this.open.values()])
      if (entry.tab.floorId === floorId) this.removed(entry);
    const engine = this.engines.get(floorId);
    this.engines.delete(floorId);
    const [running] = engine ? await engine : [undefined];
    await running?.close();
    await this.browsers.forget(this.profileOf(floorId));
  }

  async shutdown(): Promise<void> {
    for (const key of [...this.followed.keys()]) await this.release(key);
    this.endWatchers([...this.open.values()]);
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
        if (entry) this.removed(entry);
      },
    };
  }

  private removeTabsOf(browser: string): void {
    for (const entry of [...this.open.values()]) if (entry.browser === browser) this.removed(entry);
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
    this.open.set(tab.id, {
      tab,
      page,
      watchers: new Set(),
      browser,
      holding: Promise.resolve(),
    });
    this.events.publish({ type: 'office.changed' });
    return tab;
  }

  private removed(entry: Open): void {
    this.open.delete(entry.tab.id);
    this.endWatchers([entry]);
    this.events.publish({ type: 'office.changed' });
  }

  private async onPage<T>(
    tabId: string,
    act: (page: BrowserPage) => Promise<Result<T, BrowserFailure>>,
  ): Promise<Result<T, TabFailure>> {
    const entry = this.open.get(tabId);
    return entry ? act(entry.page) : Fail(new BrowserTabNotFoundFailure(tabId));
  }

  private async unwatched(entry: Open, watcher: FrameWatcher): Promise<void> {
    if (!entry.watchers.delete(watcher) || entry.watchers.size > 0) return;
    await entry.page.unwatch();
  }

  /** Tells the panes of tabs that went, and lets go of them. */
  private endWatchers(entries: readonly Open[]): void {
    for (const entry of entries) {
      const watchers = [...entry.watchers];
      entry.watchers.clear();
      for (const watcher of watchers) watcher.ended();
    }
  }

  /** The floor's browser profile, where its sign-ins last. */
  private profileOf(floorId: string): string {
    return this.dataFolder.floorPath(floorId, 'browser');
  }
}
