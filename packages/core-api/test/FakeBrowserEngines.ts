import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type {
  BrowserFrame,
  BrowserInput,
  Framed,
  FrameScripts,
  PageBeneath,
  PageDialog,
  PageFocus,
  PageHold,
} from '../src/domain/models/Browser';
import { BrowserFailure } from '../src/domain/models/BrowserFailure';
import { PageHeldByDialogFailure } from '../src/domain/models/PageHeldByDialogFailure';
import type {
  BrowserEngine,
  BrowserEngines,
  BrowserPage,
  BrowserPageEvents,
} from '../src/domain/ports/BrowserEngines';

/** A page that only remembers what it was asked; the test draws its pictures. */
export class FakeBrowserPage implements BrowserPage {
  readonly calls: string[] = [];
  readonly inputs: BrowserInput[] = [];
  evaluated: unknown = 'value';
  /** Answers each script by what it says, when a test needs more than one fixed answer. */
  answer: ((expression: string) => unknown) | undefined;
  failing: string | undefined;
  closed = false;
  /** The dialogs the page has to tell of. */
  dialogs: PageDialog[] = [];
  /** A dialog nobody here answers is open: no script runs. */
  held = false;
  /** What the browser finds at a point, or why it cannot say, and the points it was asked about. */
  under: PageBeneath | BrowserFailure = 'seen';
  readonly looked: [number, number][] = [];
  private onFrame: ((frame: BrowserFrame) => void) | undefined;
  /** What the frame tree says the frame asked about shows, or why it cannot say. */
  framed: string | Framed | BrowserFailure | undefined;
  /** The holds asked for, and what each says of a key or text sent while it lasts. */
  readonly holds: FrameScripts[] = [];
  says: readonly ('got' | 'held')[] = ['got'];
  unholdable: string | undefined;
  /** Whether the hold under way still holds every frame. */
  intact: () => boolean = () => true;
  private tell: ((input: BrowserInput) => void) | undefined;

  constructor(
    readonly id: string,
    readonly url: string,
  ) {}

  private act(call: string): Result<void, BrowserFailure> {
    this.calls.push(call);
    return this.failing ? Fail(new BrowserFailure(this.failing)) : Ok(undefined);
  }

  async navigate(url: string) {
    return this.act(`navigate ${url}`);
  }

  async back() {
    return this.act('back');
  }

  async forward() {
    return this.act('forward');
  }

  async reload() {
    return this.act('reload');
  }

  async watch(
    width: number,
    height: number,
    scale: number,
    onFrame: (frame: BrowserFrame) => void,
  ) {
    this.onFrame = onFrame;
    return this.act(`watch ${width}x${height}@${scale}`);
  }

  async unwatch() {
    this.onFrame = undefined;
    this.calls.push('unwatch');
  }

  async input(input: BrowserInput) {
    this.inputs.push(input);
    this.tell?.(input);
    return this.act(`input ${input.kind}`);
  }

  /** As a page whose guard sees each key go down, and each text go in. */
  async hold(
    scripts: FrameScripts,
    said: (text: string) => void,
  ): Promise<Result<PageHold, BrowserFailure>> {
    this.calls.push('hold');
    if (this.unholdable) return Fail(new BrowserFailure(this.unholdable));
    this.holds.push(scripts);
    const id = /"id":"([^"]+)"/.exec(scripts.release)?.[1];
    this.tell = (input) => {
      if (input.kind === 'mouse' || input.kind === 'wheel') return;
      if (input.kind === 'key' && input.type !== 'keyDown') return;
      for (const kind of this.says) said(JSON.stringify({ hold: id, kind }));
    };
    return Ok({
      intact: () => this.intact(),
      release: async () => {
        this.tell = undefined;
        this.calls.push('release');
      },
    });
  }

  evaluate(expression: string): Promise<Result<unknown, BrowserFailure>> {
    return this.ran('evaluate', expression);
  }

  inspect(expression: string): Promise<Result<unknown, BrowserFailure>> {
    return this.ran('inspect', expression);
  }

  private async ran(how: string, expression: string): Promise<Result<unknown, BrowserFailure>> {
    const [, failure] = this.act(`${how} ${expression}`);
    if (failure) return Fail(failure);
    if (this.held) return Fail(new PageHeldByDialogFailure());
    return Ok(this.answer ? this.answer(expression) : this.evaluated);
  }

  async framedAddress(expression: string): Promise<Result<Framed | undefined, BrowserFailure>> {
    this.calls.push(`framedAddress ${expression}`);
    if (this.framed instanceof BrowserFailure) return Fail(this.framed);
    return Ok(typeof this.framed === 'string' ? { address: this.framed } : this.framed);
  }

  /** As the page answers a look at its focus: true is on it, 'within' and 'inside' inside it, anything else elsewhere. */
  async focusSight(expression: string): Promise<Result<PageFocus, BrowserFailure>> {
    const [seen, failure] = await this.ran('focusSight', expression);
    if (failure) return Fail(failure);
    if (seen === 'within' || seen === 'inside') return Ok(seen);
    return Ok(seen === true ? 'there' : 'elsewhere');
  }

  async holdFocus() {
    return this.act('holdFocus');
  }

  async beneath(x: number, y: number): Promise<Result<PageBeneath, BrowserFailure>> {
    this.looked.push([x, y]);
    this.calls.push(`beneath ${x},${y}`);
    return this.under instanceof BrowserFailure ? Fail(this.under) : Ok(this.under);
  }

  takeDialogs(): readonly PageDialog[] {
    return this.dialogs.splice(0);
  }

  async screenshot(): Promise<Result<string, BrowserFailure>> {
    const [, failure] = this.act('screenshot');
    return failure ? Fail(failure) : Ok('cG5n');
  }

  async close() {
    this.closed = true;
  }

  draw(frame: BrowserFrame): void {
    this.onFrame?.(frame);
  }
}

export class FakeBrowserEngine implements BrowserEngine {
  readonly pages: FakeBrowserPage[] = [];
  closed = false;
  failing: string | undefined;

  constructor(
    readonly profileDir: string,
    readonly events: BrowserPageEvents,
    private readonly made: (page: FakeBrowserPage) => void = () => undefined,
  ) {}

  async newPage(url: string): Promise<Result<BrowserPage, BrowserFailure>> {
    if (this.failing) return Fail(new BrowserFailure(this.failing));
    const page = new FakeBrowserPage(`page-${this.pages.length + 1}`, url);
    this.pages.push(page);
    this.made(page);
    return Ok(page);
  }

  /** A pop-up the page opened. */
  popup(from: FakeBrowserPage | undefined, url: string): FakeBrowserPage {
    const page = new FakeBrowserPage(`page-${this.pages.length + 1}`, url);
    this.pages.push(page);
    this.events.opened(page, from, { title: '', url });
    return page;
  }

  async close() {
    this.closed = true;
  }
}

export class FakeBrowserEngines implements BrowserEngines {
  readonly launched: FakeBrowserEngine[] = [];
  readonly forgotten: string[] = [];
  failing: string | undefined;
  /** Prepares each new page as it opens, before anyone uses it. */
  onPage: ((page: FakeBrowserPage) => void) | undefined;

  async launch(
    profileDir: string,
    events: BrowserPageEvents,
  ): Promise<Result<BrowserEngine, BrowserFailure>> {
    if (this.failing) return Fail(new BrowserFailure(this.failing));
    const engine = new FakeBrowserEngine(profileDir, events, (page) => this.onPage?.(page));
    this.launched.push(engine);
    return Ok(engine);
  }

  /** Browsers it follows, by their address; each begins with the pages given in `pagesAt`. */
  readonly followed: FakeBrowserEngine[] = [];
  readonly pagesAt = new Map<string, readonly string[]>();

  async connect(
    endpoint: string,
    events: BrowserPageEvents,
  ): Promise<Result<BrowserEngine, BrowserFailure>> {
    if (this.failing) return Fail(new BrowserFailure(this.failing));
    const engine = new FakeBrowserEngine(endpoint, events, (page) => this.onPage?.(page));
    this.followed.push(engine);
    for (const url of this.pagesAt.get(endpoint) ?? []) engine.popup(undefined, url);
    return Ok(engine);
  }

  async forget(profileDir: string) {
    this.forgotten.push(profileDir);
  }

  get last(): FakeBrowserEngine {
    const engine = this.launched.at(-1);
    if (!engine) throw new Error('No browser launched');
    return engine;
  }

  page(index = -1): FakeBrowserPage {
    const page = this.last.pages.at(index);
    if (!page) throw new Error('No page');
    return page;
  }
}
