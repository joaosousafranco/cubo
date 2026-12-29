import { Fail, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import type {
  BrowserFrame,
  BrowserInput,
  Framed,
  FrameScripts,
  PageBeneath,
  PageDialog,
  PageFocus,
  PageHold,
} from '../../domain/models/Browser';
import { BrowserFailure } from '../../domain/models/BrowserFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeAddresses } from '../../domain/models/OfficeAddresses';
import { PageHeldByDialogFailure } from '../../domain/models/PageHeldByDialogFailure';
import { PageNotAnsweringFailure } from '../../domain/models/PageNotAnsweringFailure';
import { PageSilentFailure } from '../../domain/models/PageSilentFailure';
import type {
  BrowserEngine,
  BrowserEngines,
  BrowserPage,
  BrowserPageEvents,
} from '../../domain/ports/BrowserEngines';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PageStartScript } from '../../domain/ports/PageStartScript';
import { CdpConnection, type CdpEvent } from '../cdp-connection/CdpConnection';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CdpFields, type Fields } from '../cdp-fields/CdpFields';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CdpSockets } from '../cdp-sockets/CdpSockets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ChromeLocations } from '../chrome-locations/ChromeLocations';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type ChromeLaunch, ChromeProcess } from '../chrome-process/ChromeProcess';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { QuietRemover } from '../quiet-remover/QuietRemover';
import { ChromeFrameHold, type FrameHost, OFFICE_WORLD } from './ChromeFrameHold';

/** JPEG quality of the pictures: text stays crisp at a size a local socket carries easily. */
const SCREENCAST_QUALITY = 80;

/** Dedicated workers have no Fetch of their own in Chrome: their requests come through the page that started them. */
const DEDICATED_WORKERS = ['worker'];

/** Ports a web address leaves out: a request to one cannot be told by its port, so every request is held to be checked. */
const DEFAULT_WEB_PORTS = [80, 443];

/** The most dialogs kept to tell of: a page that keeps opening them is told of by its latest. */
const KEPT_DIALOGS = 5;

/**
 * How long a followed page is waited for as it is attached: one with a dialog already open answers nothing until that
 * is answered, and a healthy one answers in milliseconds.
 */
export const FOLLOWED_PAGE_MS = 3000;

const DIALOGS = ['alert', 'confirm', 'prompt', 'beforeunload'] as const;

/** The node itself; what CSS draws by an element is that element's. */
const ITS_NODE = `let node = this;
  while (!(node instanceof Node)) node = node.element;`;

/**
 * The plain elements a page can give a shadow root of its own, beside its custom elements. Chrome has roots of its own on
 * others, as <details>, and reading the mode of one of those ends the page. `PageScripts.ts` has its own `SHADOW_HOSTS`,
 * which differs from this one only by `body`.
 */
const SHADOW_HOSTS = [
  'article',
  'aside',
  'blockquote',
  'body',
  'div',
  'footer',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'main',
  'nav',
  'p',
  'section',
  'span',
];

/**
 * Run on a node, in the office's world: whether it is a frame, something a closed shadow root keeps from the page's
 * scripts, or a drawing of another part of the page.
 */
const NODE_KIND = `function () {
  ${ITS_NODE}
  // By its local name: an element made under a prefix is called by both.
  if (['iframe', 'frame', 'fencedframe', 'object', 'embed'].includes(node.localName)) return 'frame';
  for (let root = node.getRootNode(); root instanceof ShadowRoot; root = root.host.getRootNode()) {
    const { host } = root;
    // A root of the page's that its host does not give is closed. Chrome's own roots are told apart by their host.
    const paged = host.localName.includes('-') || ${JSON.stringify(SHADOW_HOSTS)}.includes(host.localName);
    if (paged && host.shadowRoot !== root) return 'closed';
  }
  return node instanceof SVGUseElement ? 'use' : 'seen';
}`;

/** Run on a node of what a drawing draws: whether a link there is what a click would follow. */
const DRAWN_LINK = `function () {
  ${ITS_NODE}
  for (let root = node.getRootNode(); root instanceof ShadowRoot && root.host.localName === 'use';
      node = root.host, root = node.getRootNode())
    for (let each = node; each && each !== root; each = each.parentNode)
      if (each.localName === 'a') return 'link';
  return 'none';
}`;

/** The elements that hold a document of their own, as `PageScripts.ts` lists them. */
const FRAMING = ['iframe', 'frame', 'fencedframe', 'object', 'embed'];
/** The most closed shadow roots looked through, one inside another. */
const CLOSED_DEPTH = 16;
/**
 * Run on a closed shadow root: the element that has the focus in it, through the open roots inside; with none, whether
 * the focus is on the root's host.
 */
const FOCUS_IN_ROOT = `function () {
  let at = this.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at ?? this.host.getRootNode().activeElement === this.host;
}`;
/** Run on an element: whether it still has the focus, up through every root that holds it. */
const STILL_FOCUSED = `function () {
  let at = this;
  let root = Node.prototype.getRootNode.call(at);
  while (root instanceof ShadowRoot) {
    if (root.activeElement !== at) return false;
    at = root.host;
    root = Node.prototype.getRootNode.call(at);
  }
  return root === document && (document.activeElement ?? document.body ?? document.documentElement) === at;
}`;
/** The kinds of shadow root Chrome tells of. */
const ROOT_TYPES = ['open', 'closed', 'user-agent'];
const BUTTONS = { none: 0, left: 1, right: 2, middle: 4 } as const;

/** Every target the browser opens, frames and workers included, is attached and held until it is guarded. */
const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };

/** The targets that hold documents, which the office's start script runs in. */
const DOCUMENTS = ['page', 'iframe'];

/** A target the browser attached to on its own, and the session it was attached from. */
type Attached = {
  readonly targetId: string;
  readonly type: string;
  readonly parent: string | undefined;
};

/** Where in the office's world the objects of one look are made, to be let go of together. */
type Held = { readonly executionContextId: number; readonly objectGroup: string };

/** One page of Chrome, reached on its own DevTools session. */
class ChromePage implements BrowserPage {
  /** The unique id of each of the office's worlds in the page, by the number Chrome answers for it. */
  private readonly worlds = new Map<number, string>();
  /** The office's world in each frame, by the frame's id, as last told. */
  private readonly frameWorlds = new Map<string, string>();
  private holding:
    | { readonly hold: ChromeFrameHold; readonly says: string; said(text: string): void }
    | undefined;
  /** The holds of the page under way. */
  private readonly holds = new Set<ChromeFrameHold>();
  /** How many times the tab has shown another document, one brought back from its history included. */
  private documents = 0;
  /** The last look for the office's world; the next one waits for it. */
  private looking: Promise<unknown> = Promise.resolve();
  private onFrame: ((frame: BrowserFrame) => void) | undefined;
  private focusHeld = false;
  /** The dialogs dismissed and not yet told of. */
  private dismissed: PageDialog[] = [];
  /** In a followed browser, the dialog open now, and the calls that wait behind it. */
  private shown: PageDialog | undefined;
  private readonly behindDialog = new Set<() => void>();
  /** A followed page that did not answer as it was attached: a dialog open before then holds it. */
  private unanswering = false;
  /** How many points were looked at: the objects of each are let go of together. */
  private looks = 0;
  closing = false;

  constructor(
    private readonly cdp: CdpConnection,
    private readonly fields: CdpFields,
    readonly id: string,
    private readonly sessionId: string,
    /** A page of a followed browser, the person's own: where its focus is stays as they have it. */
    private readonly followed: boolean,
    /** The sessions of the page's frames from other sites. */
    private readonly frameSessions: () => readonly string[],
  ) {}

  /**
   * A dialog holds its page, and the calls made to it, until it is answered: where the office does not answer, a call
   * fails at once instead. Turning page logs off, no longer attaching to what the page makes and taking a script back
   * are sent all the same, to be done when the page goes on.
   */
  private send(
    method: string,
    params: Fields = {},
    sessionId = this.sessionId,
    /** It takes back what was put in the page. */
    takesBack = false,
  ): Promise<Result<Fields, BrowserFailure>> {
    if (!this.followed) return this.cdp.send(method, params, sessionId);
    const held = this.shown !== undefined || this.unanswering;
    // Held with no dialog heard of: the page has only not answered.
    const unheard = () => (this.shown ? new PageHeldByDialogFailure() : new PageSilentFailure());
    // A script left registered would run in every document the person's page shows from then on.
    const undoes =
      takesBack ||
      method === 'Runtime.disable' ||
      method === 'Page.removeScriptToEvaluateOnNewDocument' ||
      (method === 'Target.setAutoAttach' && params.autoAttach === false);
    if (held && !undoes) return Promise.resolve(Fail(unheard()));
    return new Promise((resolve) => {
      const sent = method.startsWith('Input.') ? 'input' : 'call';
      const give = () => resolve(Fail(held ? unheard() : new PageHeldByDialogFailure(sent)));
      if (held) give();
      else this.behindDialog.add(give);
      void this.cdp.send(method, params, sessionId).then((answer) => {
        this.behindDialog.delete(give);
        resolve(answer);
      });
    });
  }

  dialogOpened(params: Fields): void {
    const type = this.fields.text(params, 'type');
    const dialog = {
      kind: DIALOGS.find((kind) => kind === type) ?? 'alert',
      message: this.fields.text(params, 'message'),
      dismissed: !this.followed,
    };
    if (this.followed) {
      this.shown = dialog;
      for (const give of this.behindDialog) give();
      this.behindDialog.clear();
      return;
    }
    this.dismissed = [...this.dismissed, dialog].slice(-KEPT_DIALOGS);
    void this.send('Page.handleJavaScriptDialog', { accept: false });
  }

  dialogClosed(): void {
    this.shown = undefined;
  }

  takeDialogs(): readonly PageDialog[] {
    if (this.followed) return this.shown ? [this.shown] : [];
    const taken = this.dismissed;
    this.dismissed = [];
    return taken;
  }

  /** Turns on the page's events. */
  async prepare(): Promise<void> {
    if (!this.followed) {
      await this.send('Page.enable');
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const silence = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        this.unanswering = true;
        resolve();
      }, FOLLOWED_PAGE_MS);
    });
    // Its answer, however late, says the page goes on.
    const enabling = this.cdp.send('Page.enable', {}, this.sessionId, { patient: true });
    const answered = enabling.then(() => {
      clearTimeout(timer);
      this.unanswering = false;
    });
    await Promise.race([answered, silence]);
  }

  /** Kept on once turned on: turning it off blurs what has the focus, and closes the lists open on it. */
  async holdFocus(): Promise<Result<void, BrowserFailure>> {
    if (this.followed || this.focusHeld) return Ok(undefined);
    const [, failure] = await this.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (failure) return Fail(failure);
    this.focusHeld = true;
    return Ok(undefined);
  }

  /** A script world was made in the page: the office's own in the main frame, which has the target's id, is kept. */
  worldMade(params: Fields): void {
    const context = this.fields.record(params, 'context');
    const about = this.fields.record(context, 'auxData');
    if (
      this.fields.text(context, 'name') !== OFFICE_WORLD ||
      this.fields.text(about, 'type') !== 'isolated'
    )
      return;
    const frameId = this.fields.text(about, 'frameId');
    this.frameWorlds.set(frameId, this.fields.text(context, 'uniqueId'));
    if (frameId === this.id)
      this.worlds.set(this.fields.number(context, 'id'), this.fields.text(context, 'uniqueId'));
  }

  /** The tab shows another document: its main frame navigated, which a move within the document is not. */
  navigated(): void {
    this.documents += 1;
  }

  worldsGone(): void {
    this.worlds.clear();
  }

  async navigate(url: string): Promise<Result<void, BrowserFailure>> {
    const [result, failure] = await this.send('Page.navigate', { url });
    if (failure) return Fail(failure);
    const error = this.fields.text(result, 'errorText');
    return error ? Fail(new BrowserFailure(`${url}: ${error}`)) : Ok(undefined);
  }

  back(): Promise<Result<void, BrowserFailure>> {
    return this.history(-1);
  }

  forward(): Promise<Result<void, BrowserFailure>> {
    return this.history(1);
  }

  async reload(): Promise<Result<void, BrowserFailure>> {
    return this.done(await this.send('Page.reload'));
  }

  async watch(
    width: number,
    height: number,
    scale: number,
    onFrame: (frame: BrowserFrame) => void,
  ): Promise<Result<void, BrowserFailure>> {
    this.onFrame = onFrame;
    const size = { width: Math.round(width), height: Math.round(height) };
    const [, metricsFailure] = await this.send('Emulation.setDeviceMetricsOverride', {
      ...size,
      deviceScaleFactor: scale,
      mobile: false,
    });
    if (metricsFailure) return Fail(metricsFailure);
    return this.done(
      await this.send('Page.startScreencast', {
        format: 'jpeg',
        quality: SCREENCAST_QUALITY,
        maxWidth: Math.round(size.width * scale),
        maxHeight: Math.round(size.height * scale),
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
        return this.done(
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
        return this.done(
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
        return this.done(
          await this.send('Input.dispatchKeyEvent', {
            type: input.type === 'keyUp' ? 'keyUp' : input.text ? 'keyDown' : 'rawKeyDown',
            key: input.key,
            code: input.code,
            windowsVirtualKeyCode: input.keyCode,
            nativeVirtualKeyCode: input.keyCode,
            modifiers: input.modifiers,
            ...(input.text && input.type === 'keyDown'
              ? { text: input.text, unmodifiedText: input.text }
              : {}),
          }),
        );
      case 'text':
        return this.done(await this.send('Input.insertText', { text: input.text }));
    }
  }

  evaluate(expression: string): Promise<Result<unknown, BrowserFailure>> {
    return this.run(expression);
  }

  async inspect(expression: string): Promise<Result<unknown, BrowserFailure>> {
    const [uniqueContextId, failure] = await this.inTurn(() => this.officeWorld());
    return failure ? Fail(failure) : this.run(expression, { uniqueContextId });
  }

  async framedAddress(expression: string): Promise<Result<Framed | undefined, BrowserFailure>> {
    const [about, failure] = await this.describedBy(expression);
    if (failure) return Fail(failure);
    const frameId = this.fields.text(this.fields.record(about ?? {}, 'node'), 'frameId');
    return frameId ? this.addressOfFrame(frameId) : Ok(undefined);
  }

  async focusSight(expression: string): Promise<Result<PageFocus, BrowserFailure>> {
    const [uniqueContextId, failure] = await this.inTurn(() => this.officeWorld());
    if (failure) return Fail(failure);
    this.looks += 1;
    const objectGroup = `cubo-focus-${this.looks}`;
    const [found, unfound] = await this.send('Runtime.evaluate', {
      expression,
      uniqueContextId,
      objectGroup,
    });
    if (unfound) return Fail(unfound);
    // A script that threw gives the error as its object, which is not the element asked for.
    if ('exceptionDetails' in found) return Fail(this.unseenFocus());
    const result = this.fields.record(found, 'result');
    const objectId = this.fields.text(result, 'objectId');
    if (!objectId)
      return Ok(this.fields.text(result, 'value') === 'inside' ? 'inside' : 'elsewhere');
    const sight = await this.focusFrom(objectId, objectGroup, 0);
    // Not waited for: nothing comes between what was last asked and the send.
    void this.send('Runtime.releaseObjectGroup', { objectGroup });
    return sight;
  }

  /**
   * What has the focus at an element a key would go through. Only a closed shadow root of its own can keep that from the
   * office's scripts, so the browser is asked for the root, and the root for its focused element, and so on inward. An
   * element with none is asked, along with that, whether it still has the focus: it may have moved since it was found.
   */
  private async focusFrom(
    objectId: string,
    objectGroup: string,
    depth: number,
  ): Promise<Result<PageFocus, BrowserFailure>> {
    // Sent together: the answer about the focus is the later of the two, and costs no wait of its own.
    const [[about, gone], [still, unsaid]] = await Promise.all([
      this.send('DOM.describeNode', { objectId }),
      this.send('Runtime.callFunctionOn', {
        objectId,
        functionDeclaration: STILL_FOCUSED,
        returnByValue: true,
        objectGroup,
      }),
    ]);
    if (gone) return Fail(gone);
    const node = this.fields.record(about, 'node');
    const roots = this.rootsOf(node);
    if (!roots || (still && 'exceptionDetails' in still)) return Fail(this.unseenFocus());
    // The first element is one the script has judged.
    if (depth > 0 && FRAMING.includes(this.fields.text(node, 'localName'))) return Ok('inside');
    const root = roots.find((each) => this.fields.text(each, 'shadowRootType') === 'closed');
    if (!root) {
      if (unsaid) return Fail(unsaid);
      const { value } = this.fields.record(still, 'result');
      if (typeof value !== 'boolean') return Fail(this.unseenFocus());
      return Ok(value ? 'there' : 'elsewhere');
    }
    if (depth === CLOSED_DEPTH) return Fail(this.unseenFocus());
    const [world, unmade] = await this.createWorld();
    if (unmade) return Fail(unmade);
    const [resolved, unresolved] = await this.send('DOM.resolveNode', {
      backendNodeId: this.fields.number(root, 'backendNodeId'),
      executionContextId: this.fields.number(world, 'executionContextId'),
      objectGroup,
    });
    if (unresolved) return Fail(unresolved);
    const [answer, unasked] = await this.send('Runtime.callFunctionOn', {
      objectId: this.fields.text(this.fields.record(resolved, 'object'), 'objectId'),
      functionDeclaration: FOCUS_IN_ROOT,
      objectGroup,
    });
    if (unasked) return Fail(unasked);
    if ('exceptionDetails' in answer) return Fail(this.unseenFocus());
    const result = this.fields.record(answer, 'result');
    const inner = this.fields.text(result, 'objectId');
    if (inner) {
      const [sight, unseeable] = await this.focusFrom(inner, objectGroup, depth + 1);
      if (unseeable) return Fail(unseeable);
      return Ok(sight === 'there' ? 'within' : sight);
    }
    // Nothing in the root has the focus: it is on the root's host, or has left it.
    const value = result.value;
    if (typeof value !== 'boolean') return Fail(this.unseenFocus());
    return Ok(value ? 'there' : 'elsewhere');
  }

  private unseenFocus(): BrowserFailure {
    return new BrowserFailure(
      'Cubo could not see where the focus is in a part of the page that it keeps to itself.',
    );
  }

  /** The shadow roots of a node Chrome described; nothing when the answer is not one of a node Cubo knows. */
  private rootsOf(node: Fields): readonly Fields[] | undefined {
    const { shadowRoots } = node;
    if (!this.fields.text(node, 'localName')) return undefined;
    // An element with no root has no list of them.
    if (shadowRoots === undefined) return [];
    const roots = this.fields.list(node, 'shadowRoots');
    const known = (root: Fields) => ROOT_TYPES.includes(this.fields.text(root, 'shadowRootType'));
    // What is no list, or holds what is no root, gives fewer roots than it says it has.
    return Array.isArray(shadowRoots) && shadowRoots.length === roots.length && roots.every(known)
      ? roots
      : undefined;
  }

  /** What the browser says of the element a script gives in the office's world; nothing when it gives none. */
  private async describedBy(
    expression: string,
  ): Promise<Result<Fields | undefined, BrowserFailure>> {
    const [uniqueContextId, failure] = await this.inTurn(() => this.officeWorld());
    if (failure) return Fail(failure);
    this.looks += 1;
    const objectGroup = `cubo-framed-${this.looks}`;
    const [found, unfound] = await this.send('Runtime.evaluate', {
      expression,
      uniqueContextId,
      objectGroup,
    });
    if (unfound) return Fail(unfound);
    const objectId = this.fields.text(this.fields.record(found, 'result'), 'objectId');
    if (!objectId) return Ok(undefined);
    const [about, gone] = await this.send('DOM.describeNode', { objectId });
    await this.send('Runtime.releaseObjectGroup', { objectGroup });
    return gone ? Fail(gone) : Ok(about);
  }

  /** What a frame shows: from the frame trees, or, for one of another site not attached to, from its target. */
  private async addressOfFrame(
    frameId: string,
  ): Promise<Result<Framed | undefined, BrowserFailure>> {
    for (const sessionId of [this.sessionId, ...this.frameSessions()]) {
      const [tree] = await this.send('Page.getFrameTree', {}, sessionId);
      const frame = this.frameIn(this.fields.record(tree ?? {}, 'frameTree'), frameId);
      if (frame) {
        const address = `${this.fields.text(frame, 'url')}${this.fields.text(frame, 'urlFragment')}`;
        const loader = this.fields.text(frame, 'loaderId');
        return Ok(loader ? { address, loader } : { address });
      }
    }
    const [all, failure] = await this.cdp.send('Target.getTargets', {});
    if (failure) return Fail(failure);
    const target = this.fields
      .list(all, 'targetInfos')
      .find((each) => this.fields.text(each, 'targetId') === frameId);
    if (!target) return Ok(undefined);
    const address = this.fields.text(target, 'url');
    // Cubo's own browser is attached to its frames already, so only a followed one leaves one out of every tree.
    const loader = this.followed ? await this.loaderOf(frameId) : '';
    return Ok(loader ? { address, loader } : { address });
  }

  /** The document a frame of another site has loaded, attached to for the length of this one look. */
  private async loaderOf(targetId: string): Promise<string> {
    const [attached] = await this.cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const sessionId = this.fields.text(attached ?? {}, 'sessionId');
    if (!sessionId) return '';
    const [tree] = await this.send('Page.getFrameTree', {}, sessionId);
    await this.cdp.send('Target.detachFromTarget', { sessionId });
    const frame = this.fields.record(this.fields.record(tree ?? {}, 'frameTree'), 'frame');
    return this.fields.text(frame, 'loaderId');
  }

  private frameIn(tree: Fields, frameId: string): Fields | undefined {
    const frame = this.fields.record(tree, 'frame');
    if (this.fields.text(frame, 'id') === frameId) return frame;
    for (const child of this.fields.list(tree, 'childFrames')) {
      const found = this.frameIn(child, frameId);
      if (found) return found;
    }
    return undefined;
  }

  async hold(
    scripts: FrameScripts,
    said: (text: string) => void,
  ): Promise<Result<PageHold, BrowserFailure>> {
    const hold = new ChromeFrameHold(this.fields, this.frameHost(), scripts);
    this.holding = { hold, says: scripts.says, said };
    this.holds.add(hold);
    this.frameWorlds.clear();
    // One brought back from the history is not new: nothing of the hold runs in it.
    const shown = this.documents;
    const [held, failure] = await this.inTurn(() => hold.arm());
    if (failure) {
      this.holds.delete(hold);
      this.holding = undefined;
      return Fail(failure);
    }
    return Ok({
      release: async () => {
        await this.inTurn(() => held.release());
        this.holds.delete(hold);
        if (this.holding?.hold === hold) this.holding = undefined;
      },
      intact: () => this.documents === shown && held.intact(),
    });
  }

  /** A frame of another site attached: held too, when the page is. */
  joined(sessionId: string): void {
    void this.holding?.hold.join(sessionId);
  }

  /** A script of the office's called to say something. */
  bound(params: Fields): void {
    if (this.holding && this.fields.text(params, 'name') === this.holding.says)
      this.holding.said(this.fields.text(params, 'payload'));
  }

  private frameHost(): FrameHost {
    return {
      pageId: this.id,
      followed: this.followed,
      send: (method, params, sessionId, undoes) => this.send(method, params, sessionId, undoes),
      sessions: () => [this.sessionId, ...this.frameSessions()],
      worldOf: (frameId) => this.frameWorlds.get(frameId),
      othersHold: (hold) => [...this.holds].some((each) => each !== hold),
    };
  }

  /** One turn with Runtime at a time: the end of one would stop another from hearing of its worlds. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.looking.then(work);
    this.looking = turn;
    return turn;
  }

  async beneath(x: number, y: number): Promise<Result<PageBeneath, BrowserFailure>> {
    const spot = { x: Math.round(x), y: Math.round(y) };
    const [node, none] = await this.nodeAt(spot, false);
    if (none) return none.message.startsWith('No node found') ? Ok('nothing') : Fail(none);
    // A frame of the same site gives the node in it; one from another site gives the frame itself.
    if (this.fields.text(node, 'frameId') !== this.id) return Ok('frame');
    return this.kindOf(this.fields.number(node, 'backendNodeId'), spot);
  }

  private nodeAt(
    spot: { readonly x: number; readonly y: number },
    drawn: boolean,
  ): Promise<Result<Fields, BrowserFailure>> {
    return this.send('DOM.getNodeForLocation', {
      ...spot,
      includeUserAgentShadowDOM: drawn,
      ignorePointerEventsNone: false,
    });
  }

  /** A node the office's world cannot be shown is taken as one no script reads. */
  private async kindOf(
    backendNodeId: number,
    spot: { readonly x: number; readonly y: number },
  ): Promise<Result<PageBeneath, BrowserFailure>> {
    const [world, unmade] = await this.createWorld();
    if (unmade) return Fail(unmade);
    this.looks += 1;
    const held = {
      executionContextId: this.fields.number(world, 'executionContextId'),
      objectGroup: `cubo-beneath-${this.looks}`,
    };
    const kind = await this.readAt(backendNodeId, spot, held);
    await this.send('Runtime.releaseObjectGroup', { objectGroup: held.objectGroup });
    return Ok(kind);
  }

  private async readAt(
    backendNodeId: number,
    spot: { readonly x: number; readonly y: number },
    held: Held,
  ): Promise<PageBeneath> {
    const objectId = await this.objectOf(backendNodeId, held);
    const kind = await this.textOn(objectId, NODE_KIND);
    if (kind === 'frame') return 'frame';
    if (kind !== 'seen' && kind !== 'use') return 'closed';
    if (kind === 'use' && (await this.drawsLink(spot, held))) return 'closed';
    return (await this.slotted(objectId, this.chain(true), held)) ? 'closed' : 'seen';
  }

  /** A node as an object of the office's world; none when it cannot be shown to it. */
  private async objectOf(backendNodeId: number, held: Held): Promise<string> {
    const [resolved] = await this.send('DOM.resolveNode', { backendNodeId, ...held });
    return this.fields.text(this.fields.record(resolved ?? {}, 'object'), 'objectId');
  }

  /** What a function run on an object answers in words; nothing when it cannot be run. */
  private async textOn(objectId: string, functionDeclaration: string): Promise<string> {
    if (!objectId) return '';
    const [answer] = await this.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration,
      returnByValue: true,
    });
    return this.fields.text(this.fields.record(answer ?? {}, 'result'), 'value');
  }

  /** What a click on a drawing of another part of the page would follow is inside it, where no script looks. */
  private async drawsLink(
    spot: { readonly x: number; readonly y: number },
    held: Held,
  ): Promise<boolean> {
    const [node] = await this.nodeAt(spot, true);
    const inside = await this.objectOf(this.fields.number(node ?? {}, 'backendNodeId'), held);
    return (await this.textOn(inside, DRAWN_LINK)) !== 'none';
  }

  /**
   * What is run on a node to give it and all above it, through the hosts of its shadow roots, or only to the root it is
   * in. A page can name a form's fields like anything the form is read with, so each parent is read with the node's own
   * getter.
   */
  private chain(throughHosts: boolean): string {
    const up = throughHosts ? 'node instanceof ShadowRoot ? node.host : ' : '';
    return `function () {
  ${ITS_NODE}
  const chain = [];
  while (node) {
    if (node instanceof Element || node instanceof Text) chain.push(node);
    node = ${up}Reflect.get(Node.prototype, 'parentNode', node);
  }
  return chain;
}`;
  }

  /**
   * Whether a node, or one that holds it, is shown through a slot a closed shadow root keeps: a link, a button or a
   * label around that slot takes the click, and no script of the page's sees it. Only the browser tells which slot shows
   * a node. What cannot be looked through counts as kept.
   */
  private async slotted(objectId: string, chain: string, held: Held): Promise<boolean> {
    const [answer] = await this.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration: chain,
      objectGroup: held.objectGroup,
    });
    const listed = this.fields.text(this.fields.record(answer ?? {}, 'result'), 'objectId');
    const [own] = await this.send('Runtime.getProperties', {
      objectId: listed,
      ownProperties: true,
    });
    const nodes = this.fields
      .list(own ?? {}, 'result')
      .filter((property) => /^\d+$/.test(this.fields.text(property, 'name')))
      .map((property) => this.fields.text(this.fields.record(property, 'value'), 'objectId'));
    if (nodes.length === 0) return true;
    // Asked together: one at a time, a node deep in its page would take far longer.
    const described = await Promise.all(
      nodes.map((node) => this.send('DOM.describeNode', { objectId: node })),
    );
    for (const [index, [about, undescribed]] of described.entries()) {
      if (undescribed) return true;
      // What the node clicked holds itself, text put right in it included, may be shown by a closed root of its own.
      if (index === 0 && this.hasClosedRoot(about)) return true;
      const slot = this.fields.record(this.fields.record(about, 'node'), 'assignedSlot');
      if (Object.keys(slot).length === 0) continue;
      const shownBy = await this.objectOf(this.fields.number(slot, 'backendNodeId'), held);
      if ((await this.textOn(shownBy, NODE_KIND)) !== 'seen') return true;
      // An open root's slot may itself be shown through a closed one.
      if (await this.slotted(shownBy, this.chain(false), held)) return true;
    }
    return false;
  }

  private hasClosedRoot(described: Fields): boolean {
    return this.fields
      .list(this.fields.record(described, 'node'), 'shadowRoots')
      .some((root) => this.fields.text(root, 'shadowRootType') === 'closed');
  }

  /** Chrome gives the same world again for one name, until the page is left. */
  private createWorld(): Promise<Result<Fields, BrowserFailure>> {
    return this.send('Page.createIsolatedWorld', { frameId: this.id, worldName: OFFICE_WORLD });
  }

  /**
   * The unique id of the office's world, made if it is not there. Chrome tells of worlds only while Runtime is on, which
   * also has it send all the page logs: it is on only for the look, with the logs kept so far discarded.
   */
  private async officeWorld(): Promise<Result<string, BrowserFailure>> {
    this.worlds.clear();
    // A page that does not answer is given its time once, not by each call of the look in turn.
    const [, stuck] = await this.send('Runtime.discardConsoleEntries');
    if (stuck && isFailure(PageNotAnsweringFailure)(stuck)) return Fail(stuck);
    const [, deaf] = await this.send('Runtime.enable');
    const found: Result<string, BrowserFailure> = deaf ? Fail(deaf) : await this.madeWorld();
    await this.send('Runtime.disable');
    return found;
  }

  private async madeWorld(): Promise<Result<string, BrowserFailure>> {
    const [world, failure] = await this.createWorld();
    if (failure) return Fail(failure);
    // A world's number may be given to one of the page's own once the page is left; its unique id never is.
    const uniqueContextId = this.worlds.get(this.fields.number(world, 'executionContextId'));
    if (!uniqueContextId) return Fail(new BrowserFailure('The page changed while it was read.'));
    return Ok(uniqueContextId);
  }

  private async run(
    expression: string,
    where: Fields = {},
  ): Promise<Result<unknown, BrowserFailure>> {
    const [result, failure] = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      ...where,
    });
    if (failure) return Fail(failure);
    const exception = this.fields.record(result, 'exceptionDetails');
    if (Object.keys(exception).length > 0) {
      const description =
        this.fields.text(this.fields.record(exception, 'exception'), 'description') ||
        this.fields.text(exception, 'text');
      return Fail(new BrowserFailure(description || 'The script failed.'));
    }
    return Ok(this.fields.record(result, 'result').value);
  }

  async screenshot(): Promise<Result<string, BrowserFailure>> {
    const [result, failure] = await this.send('Page.captureScreenshot', { format: 'png' });
    return failure ? Fail(failure) : Ok(this.fields.text(result, 'data'));
  }

  async close(): Promise<void> {
    this.closing = true;
    await this.cdp.send('Target.closeTarget', { targetId: this.id });
  }

  private done(result: Result<Fields, BrowserFailure>): Result<void, BrowserFailure> {
    const [, failure] = result;
    return failure ? Fail(failure) : Ok(undefined);
  }

  sessionIdIs(sessionId: string | undefined): boolean {
    return this.sessionId === sessionId;
  }

  /** A picture from the screencast: acknowledged so the next one comes, and passed on while someone watches. */
  framed(params: Fields): void {
    void this.send('Page.screencastFrameAck', { sessionId: params.sessionId });
    const metadata = this.fields.record(params, 'metadata');
    this.onFrame?.({
      data: this.fields.text(params, 'data'),
      width: this.fields.number(metadata, 'deviceWidth'),
      height: this.fields.number(metadata, 'deviceHeight'),
    });
  }

  private async history(step: -1 | 1): Promise<Result<void, BrowserFailure>> {
    const [history, failure] = await this.send('Page.getNavigationHistory');
    if (failure) return Fail(failure);
    const entry = this.fields.list(history, 'entries')[
      this.fields.number(history, 'currentIndex') + step
    ];
    return entry
      ? this.done(await this.send('Page.navigateToHistoryEntry', { entryId: entry.id }))
      : Ok(undefined);
  }
}

/**
 * One Chrome, over one DevTools connection, with a session per page: one the office started, or one that runs already and
 * that it only follows (`followed`), every page of it, without closing it.
 */
class ChromeEngine implements BrowserEngine {
  private readonly pages = new Map<string, ChromePage>();
  private readonly attached = new Map<string, Attached>();
  /** The followed pages being attached to, which are not among the pages yet. */
  private readonly showing = new Set<string>();
  private closing = false;

  constructor(
    private readonly cdp: CdpConnection,
    private readonly fields: CdpFields,
    private readonly chrome: ChromeLaunch,
    private readonly events: BrowserPageEvents,
    private readonly followed: boolean,
    private readonly office: OfficeAddresses,
    private readonly startScript: PageStartScript,
    release: () => void = () => undefined,
  ) {
    cdp.on((event) => void this.received(event));
    // A guard already in place follows the refused ports: another browser may launch or end after it was set.
    const unwatch = office.onRefusedPortsChange(() => void this.reguard());
    cdp.onClose(() => {
      unwatch();
      release();
      chrome.stop();
      if (!this.closing) events.ended();
    });
  }

  /** Follows the browser's pages: those of a followed one are shown; the blank one a started Chrome opens is closed. */
  async start(): Promise<Result<void, BrowserFailure>> {
    const [, failure] = await this.cdp.send('Target.setDiscoverTargets', { discover: true });
    if (failure) return Fail(failure);
    // A browser the office started keeps every request off the office's own address. Each page, frame and worker is
    // held at its start until it is guarded, so none sends a request first. One that is only followed is not ours to guard.
    if (!this.followed) {
      const [, guarding] = await this.cdp.send('Target.setAutoAttach', AUTO_ATTACH);
      if (guarding) return Fail(guarding);
    }
    const [targets] = await this.cdp.send('Target.getTargets');
    for (const target of this.fields
      .list(targets ?? {}, 'targetInfos')
      .filter((info) => this.fields.text(info, 'type') === 'page')) {
      if (this.followed) await this.show(target);
      else
        await this.cdp.send('Target.closeTarget', {
          targetId: this.fields.text(target, 'targetId'),
        });
    }
    return Ok(undefined);
  }

  async newPage(url: string): Promise<Result<BrowserPage, BrowserFailure>> {
    const [created, failure] = await this.cdp.send('Target.createTarget', { url });
    if (failure) return Fail(failure);
    return this.attach(this.fields.text(created, 'targetId'));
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

  private pageOn(sessionId: string | undefined): ChromePage | undefined {
    return [...this.pages.values()].find((page) => page.sessionIdIs(sessionId));
  }

  /** A page of a followed browser, shown once. */
  private async show(info: Fields): Promise<void> {
    const targetId = this.fields.text(info, 'targetId');
    // The browser may name a page twice, listed and as new: the second finds the first still attaching.
    if (this.pages.has(targetId) || this.showing.has(targetId)) return;
    this.showing.add(targetId);
    const [page] = await this.attach(targetId);
    this.showing.delete(targetId);
    if (page)
      this.events.opened(page, undefined, {
        title: this.fields.text(info, 'title'),
        url: this.fields.text(info, 'url'),
      });
  }

  private async attach(targetId: string): Promise<Result<ChromePage, BrowserFailure>> {
    const [attached, failure] = await this.cdp.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });
    if (failure) return Fail(failure);
    const page = new ChromePage(
      this.cdp,
      this.fields,
      targetId,
      this.fields.text(attached, 'sessionId'),
      this.followed,
      () => this.framesOf(targetId),
    );
    this.pages.set(targetId, page);
    await page.prepare();
    return Ok(page);
  }

  private isFrame(attached: Fields): boolean {
    return this.fields.text(this.fields.record(attached, 'targetInfo'), 'type') === 'iframe';
  }

  /** Keeps which session each attached target came from, to tell whose frames are whose. */
  private kept(params: Fields, parent: string | undefined): void {
    const info = this.fields.record(params, 'targetInfo');
    this.attached.set(this.fields.text(params, 'sessionId'), {
      targetId: this.fields.text(info, 'targetId'),
      type: this.fields.text(info, 'type'),
      parent,
    });
  }

  /** The page a frame's session belongs to: found up the sessions it was attached from. */
  private pageOver(sessionId: string | undefined): ChromePage | undefined {
    if (sessionId === undefined) return undefined;
    const direct = this.pageOn(sessionId);
    if (direct) return direct;
    const target = this.attached.get(sessionId);
    if (!target) return undefined;
    return target.type === 'page' ? this.pages.get(target.targetId) : this.pageOver(target.parent);
  }

  private framesOf(pageId: string): string[] {
    const page = this.pages.get(pageId);
    return [...this.attached]
      .filter(
        ([sessionId, target]) => target.type === 'iframe' && this.pageOver(sessionId) === page,
      )
      .map(([sessionId]) => sessionId);
  }

  /**
   * A target the browser attached to, held at its start: its requests to the office's ports pause so each, redirect hops
   * included, is checked; the frames and workers under it are guarded the same way. Then it goes on.
   */
  private async guard(params: Fields): Promise<void> {
    const sessionId = this.fields.text(params, 'sessionId');
    const info = this.fields.record(params, 'targetInfo');
    // Sent ahead and not waited for: Chrome answers some of these only once the target goes on, and runs a script
    // registered by then before the page's own.
    if (DOCUMENTS.includes(this.fields.text(info, 'type'))) {
      void this.cdp.send('Page.enable', {}, sessionId);
      void this.cdp.send(
        'Page.addScriptToEvaluateOnNewDocument',
        { source: this.startScript.atStart, worldName: OFFICE_WORLD },
        sessionId,
      );
      if (this.fields.text(info, 'type') === 'iframe') this.pageOver(sessionId)?.joined(sessionId);
    }
    const results = [
      await this.cdp.send('Fetch.enable', { patterns: this.patterns() }, sessionId),
      await this.cdp.send('Target.setAutoAttach', AUTO_ATTACH, sessionId),
    ];
    // A target that could not be guarded never goes on: it stays held, and is closed where it can be. That holds for
    // shared and service workers too, which make requests of their own; only a dedicated worker is let go on unguarded.
    if (
      !DEDICATED_WORKERS.includes(this.fields.text(info, 'type')) &&
      results.some(([, failed]) => failed)
    ) {
      const targetId = this.fields.text(info, 'targetId');
      await this.cdp.send('Target.closeTarget', { targetId });
      return;
    }
    if (params.waitingForDebugger === true)
      await this.cdp.send('Runtime.runIfWaitingForDebugger', {}, sessionId);
  }

  /**
   * What attached in a followed browser while a page was held: a frame is held too. What waits at its start goes on at
   * once, after what the hold asks of it: held or not, nothing that attached from a session of a page is left waiting.
   */
  private async attachedForHold(params: Fields, from: string | undefined): Promise<void> {
    const sessionId = this.fields.text(params, 'sessionId');
    if (this.isFrame(params)) this.pageOver(sessionId)?.joined(sessionId);
    if (params.waitingForDebugger === true && this.pageOver(from))
      await this.cdp.send('Runtime.runIfWaitingForDebugger', {}, sessionId);
  }

  private patterns(): { urlPattern: string }[] {
    return this.office.refusedPorts().flatMap((port) => this.patternsOf(port));
  }

  /** The refused ports changed: every target guarded so far is told the new ones. */
  private async reguard(): Promise<void> {
    if (this.followed) return;
    for (const [sessionId, { targetId }] of this.attached) {
      const [, failed] = await this.cdp.send(
        'Fetch.enable',
        { patterns: this.patterns() },
        sessionId,
      );
      // A live target the new ports could not be told to stays unguarded for them: closed where it can be.
      if (failed) await this.cdp.send('Target.closeTarget', { targetId });
    }
  }

  /** The requests to a refused port, whoever the host is called: the check itself reads the address. */
  private patternsOf(port: number): { urlPattern: string }[] {
    return [{ urlPattern: DEFAULT_WEB_PORTS.includes(port) ? '*' : `*://*:${port}/*` }];
  }

  /** A request held for its check: it fails when it goes to the office, and goes on otherwise. */
  private async screen(params: Fields, sessionId: string | undefined): Promise<void> {
    const requestId = this.fields.text(params, 'requestId');
    const url = this.fields.text(this.fields.record(params, 'request'), 'url');
    await (this.office.refuses(url)
      ? this.cdp.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }, sessionId)
      : this.cdp.send('Fetch.continueRequest', { requestId }, sessionId));
  }

  private async received({ method, params, sessionId }: CdpEvent): Promise<void> {
    if (method === 'Fetch.requestPaused' || method === 'Target.attachedToTarget') {
      if (method === 'Target.attachedToTarget') this.kept(params, sessionId);
      // A browser that is only followed is not ours to guard: its frames attach for a hold alone.
      if (this.followed) {
        if (method === 'Target.attachedToTarget') await this.attachedForHold(params, sessionId);
        return;
      }
      await (method === 'Fetch.requestPaused'
        ? this.screen(params, sessionId)
        : this.guard(params));
      return;
    }
    if (method === 'Target.detachedFromTarget') {
      this.attached.delete(this.fields.text(params, 'sessionId'));
      return;
    }
    if (method === 'Page.screencastFrame') {
      this.pageOn(sessionId)?.framed(params);
      return;
    }
    if (method === 'Page.frameNavigated') {
      // The page's own session tells of its main frame, which alone has no parent.
      if (!this.fields.text(this.fields.record(params, 'frame'), 'parentId'))
        this.pageOn(sessionId)?.navigated();
      return;
    }
    if (method === 'Page.javascriptDialogOpening') {
      this.pageOn(sessionId)?.dialogOpened(params);
      return;
    }
    if (method === 'Page.javascriptDialogClosed') {
      this.pageOn(sessionId)?.dialogClosed();
      return;
    }
    if (method === 'Runtime.executionContextCreated') {
      this.pageOver(sessionId)?.worldMade(params);
      return;
    }
    if (method === 'Runtime.bindingCalled') {
      this.pageOver(sessionId)?.bound(params);
      return;
    }
    if (method === 'Runtime.executionContextsCleared') {
      this.pageOn(sessionId)?.worldsGone();
      return;
    }
    const info = this.fields.record(params, 'targetInfo');
    const targetId = this.fields.text(info, 'targetId') || this.fields.text(params, 'targetId');
    const page = this.pages.get(targetId);
    if (method === 'Target.targetInfoChanged' && page) {
      this.events.changed(page, {
        title: this.fields.text(info, 'title'),
        url: this.fields.text(info, 'url'),
      });
    } else if (
      method === 'Target.targetCreated' &&
      this.fields.text(info, 'type') === 'page' &&
      this.followed
    ) {
      await this.show(info);
    } else if (
      method === 'Target.targetCreated' &&
      this.fields.text(info, 'type') === 'page' &&
      this.fields.text(info, 'openerId')
    ) {
      const [popup] = await this.attach(targetId);
      if (popup) {
        const opener = this.pages.get(this.fields.text(info, 'openerId'));
        this.events.opened(popup, opener, {
          title: this.fields.text(info, 'title'),
          url: this.fields.text(info, 'url'),
        });
      }
    } else if (method === 'Target.targetDestroyed' && page) {
      this.pages.delete(targetId);
      if (!page.closing) this.events.closed(page);
    }
  }
}

/** Headless Chrome browsers through the DevTools protocol, each with a profile of its own. */
@Injectable()
export class ChromeBrowserEngines implements BrowserEngines {
  constructor(
    private readonly locations: ChromeLocations,
    private readonly chrome: ChromeProcess,
    private readonly sockets: CdpSockets,
    private readonly remover: QuietRemover,
    private readonly fields: CdpFields,
    private readonly office: OfficeAddresses,
    private readonly startScript: PageStartScript,
  ) {}

  async launch(
    profileDir: string,
    events: BrowserPageEvents,
  ): Promise<Result<BrowserEngine, BrowserFailure>> {
    // Which requests to guard is known only once the office listens: a browser started before would never be guarded.
    if (this.office.ports().length === 0) {
      return Fail(new BrowserFailure('The browser cannot start before the office listens.'));
    }
    const path = this.locations.find();
    if (!path) {
      return Fail(
        new BrowserFailure(
          'Chrome is not installed: install Google Chrome or Chromium, or set CUBO_CHROME.',
        ),
      );
    }
    const [chrome, launchFailure] = await this.chrome.launch(path, profileDir);
    if (launchFailure) return Fail(launchFailure);
    // The browser's own debugging port is no address for an agent's tools or its pages either: refused from here on,
    // and given back when this browser ends. The office's own client reaches it by its socket, which no guard sees.
    // A port that cannot be read cannot be refused, so the browser does not go on without it.
    const port = Number(URL.parse(chrome.endpoint)?.port);
    if (!port) {
      chrome.stop();
      return Fail(
        new BrowserFailure('The browser started without a debugging port the office can read.'),
      );
    }
    this.office.browserListening(profileDir, port);
    const release = () => this.office.browserEnded(profileDir, port);
    const [socket, connectFailure] = await this.sockets.open(chrome.endpoint);
    if (connectFailure) {
      release();
      chrome.stop();
      return Fail(connectFailure);
    }
    const engine = new ChromeEngine(
      new CdpConnection(socket),
      this.fields,
      chrome,
      events,
      false,
      this.office,
      this.startScript,
      release,
    );
    const [, startFailure] = await engine.start();
    if (startFailure) {
      await engine.close();
      return Fail(startFailure);
    }
    return Ok(engine);
  }

  async connect(
    endpoint: string,
    events: BrowserPageEvents,
  ): Promise<Result<BrowserEngine, BrowserFailure>> {
    const [socket, failure] = await this.sockets.open(endpoint);
    if (failure) return Fail(failure);
    const engine = new ChromeEngine(
      new CdpConnection(socket),
      this.fields,
      this.followed(endpoint),
      events,
      true,
      this.office,
      this.startScript,
    );
    const [, startFailure] = await engine.start();
    if (startFailure) {
      await engine.close();
      return Fail(startFailure);
    }
    return Ok(engine);
  }

  forget(profileDir: string): Promise<void> {
    return this.remover.remove(profileDir);
  }

  /** A browser the office follows but did not start: nothing of it to stop. */
  private followed(endpoint: string): ChromeLaunch {
    return { endpoint, exited: new Promise(() => {}), stop: () => {} };
  }
}
