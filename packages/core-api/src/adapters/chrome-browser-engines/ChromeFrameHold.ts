import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { FrameScripts, PageHold } from '../../domain/models/Browser';
import { BrowserFailure } from '../../domain/models/BrowserFailure';
import { PageNotAnsweringFailure } from '../../domain/models/PageNotAnsweringFailure';
import type { CdpFields, Fields } from '../cdp-fields/CdpFields';

/** The world the office's own page scripts run in, apart from the page's. */
export const OFFICE_WORLD = 'cubo';

/** How long the frames of a page are waited for, to be held or released. */
export const ARM_LIMIT_MS = 2000;

/** The objects made to look at a frame's element, let go of together. */
const OBJECTS = 'cubo-hold';

/** What is said of a frame that is there and not held. */
const UNHELD = new BrowserFailure('A frame of the page could not be held.');

/** What a hold needs of its page. */
export type FrameHost = {
  /** The page's target, which its main frame shares the id of. */
  readonly pageId: string;
  /** In a browser that is only followed, the frames of other sites are attached to only for a hold. */
  readonly followed: boolean;
  send(
    method: string,
    params: Fields,
    sessionId: string,
    /** It takes back what a hold put in: sent though the page takes nothing else. */
    undoes?: boolean,
  ): Promise<Result<Fields, BrowserFailure>>;
  /** The page's own session first, then those of its frames from other sites. */
  sessions(): readonly string[];
  /** The unique id of the office's world in a frame, as Chrome last told of it. */
  worldOf(frameId: string): string | undefined;
  /** Whether a hold of the page other than this one is under way, and needs what this one turned on. */
  othersHold(hold: ChromeFrameHold): boolean;
};

type Frame = { readonly id: string; readonly parentId: string; readonly sessionId: string };

type Send = FrameHost['send'];

/**
 * Runs `FrameScripts` in every frame of a page, of other sites too, and in each document made until released. A frame
 * that leaves meanwhile is passed over; the main frame must take its script.
 */
export class ChromeFrameHold {
  /** The script registered for new documents, by session. */
  private readonly registered = new Map<string, string>();
  /** The sessions that did not take the script for new documents. */
  private readonly unregistered = new Set<string>();
  /** The sessions whose registering is not answered yet. */
  private readonly unanswered = new Set<string>();
  /** Where the hold's script was sent, by frame. */
  private readonly scripted = new Map<string, { sessionId: string; uniqueContextId: string }>();
  /** The sessions a look has set up. */
  private readonly swept = new Set<string>();
  private over = false;

  constructor(
    private readonly fields: CdpFields,
    private readonly host: FrameHost,
    private readonly scripts: FrameScripts,
  ) {}

  async arm(): Promise<Result<PageHold, BrowserFailure>> {
    const [, failure] = await this.inTime(this.armed());
    if (failure) {
      await this.release();
      return Fail(failure);
    }
    return Ok({ release: () => this.release(), intact: () => this.intact() });
  }

  /**
   * A frame of another site that appeared: held, like any new document, before it runs. What a frame that waits at its
   * start is asked here is sent before this first waits, so it may be let go on right after.
   */
  async join(sessionId: string): Promise<void> {
    if (this.over) return;
    // Both are sent before either is waited for: what the frame holds back is said too.
    await Promise.all([this.register(sessionId), this.listening(sessionId, this.releasing)]);
  }

  /** Registers the script for the documents a session makes. */
  private async register(sessionId: string): Promise<void> {
    // Kept at once, so the same session is not registered again while Chrome answers.
    this.registered.set(sessionId, '');
    // Until everything here is answered, the hold is not intact.
    this.unanswered.add(sessionId);
    // In a followed browser a frame's document may load before the script is registered. With the page's events on, the
    // script reaches the documents made from here on, and runs at once in the one there is. Chrome takes a session's
    // calls in the order they are made.
    // Its own frames of further sites are attached to in turn, whenever it makes them.
    const following = this.host.followed
      ? this.answered(sessionId, [
          this.attaching(sessionId, this.releasing),
          this.host.send('Page.enable', {}, sessionId),
        ])
      : Promise.resolve();
    const [added, failure] = await this.host.send(
      'Page.addScriptToEvaluateOnNewDocument',
      {
        source: this.scripts.other,
        worldName: OFFICE_WORLD,
        ...(this.host.followed ? { runImmediately: true } : {}),
      },
      sessionId,
    );
    if (failure) this.unregistered.add(sessionId);
    const identifier = this.fields.text(added ?? {}, 'identifier');
    this.registered.set(sessionId, identifier);
    // Not waited for: a page's events may be long in coming on.
    void following.then(() => this.unanswered.delete(sessionId));
    // Answered once released: taken back here, for the release has gone by.
    if (this.over) await this.unregister(sessionId, identifier);
  }

  /** Notes a session that would not do what the hold asked of it. */
  private async answered(
    sessionId: string,
    calls: readonly Promise<Result<unknown, BrowserFailure>>[],
  ): Promise<void> {
    const answers = await Promise.all(calls);
    if (answers.some(([, failure]) => failure)) this.unregistered.add(sessionId);
  }

  private async release(): Promise<void> {
    if (this.over) return;
    this.over = true;
    await this.inTime(this.released());
  }

  private intact(): boolean {
    return !this.over && !this.failedIn(this.unregistered, this.unanswered);
  }

  /** Whether a session there still is, is among those that failed: one that has gone needs nothing. */
  private failedIn(...failed: ReadonlySet<string>[]): boolean {
    return this.host.sessions().some((sessionId) => failed.some((each) => each.has(sessionId)));
  }

  private async armed(): Promise<Result<void, BrowserFailure>> {
    const held = new Set<string>();
    const within = new Set<string>();
    const refused = new Map<string, BrowserFailure>();
    let listed: Frame[] = [];
    // Listed again after: a frame made meanwhile has the script for new documents, not yet what the main frame does.
    // And again while frames of further sites attach, each only once the one above it has, until time is up.
    for (
      let pass = 0;
      pass < 2 || (!this.over && this.host.sessions().some((id) => !this.swept.has(id)));
      pass += 1
    ) {
      listed = await this.sweep(held, within, refused);
    }
    if (!held.has(this.host.pageId))
      return Fail(
        refused.get(this.host.pageId) ?? new BrowserFailure('The page changed while it was held.'),
      );
    if (listed.some(({ id }) => !held.has(id)) && (await this.leftUnheld(held, within, listed)))
      return Fail(UNHELD);
    // One that has gone since needs no script.
    if (this.failedIn(this.unregistered)) return Fail(UNHELD);
    await this.closed(this.arming);
    return Ok(undefined);
  }

  /**
   * Whether a frame that was listed is still there with no hold, once those without one were tried again. One that is
   * gone needs none.
   */
  private async leftUnheld(
    held: Set<string>,
    within: Set<string>,
    listed: readonly Frame[],
  ): Promise<boolean> {
    const again = await this.sweep(held, within, new Map());
    if (again.every(({ id }) => held.has(id))) return false;
    const seen = new Set([...listed, ...again].map(({ id }) => id));
    return (await this.frames()).some(({ id }) => !held.has(id) && seen.has(id));
  }

  /** Runs its script in each frame that has not taken one, noting those that did; gives the frames there are. */
  private async sweep(
    held: Set<string>,
    within: Set<string>,
    refused: Map<string, BrowserFailure>,
  ): Promise<Frame[]> {
    const sessions = this.host.sessions();
    await Promise.all(sessions.map((sessionId) => this.opened(sessionId)));
    for (const sessionId of sessions) this.swept.add(sessionId);
    const listed = await this.frames();
    const scripted: [Frame, string][] = [];
    for (const frame of listed) {
      if (!held.has(frame.id)) scripted.push([frame, await this.scriptFor(frame, within)]);
    }
    await Promise.all(
      scripted.map(async ([frame, script]) => {
        const [, failure] = await this.run(frame, script, this.arming);
        if (failure) refused.set(frame.id, failure);
        else held.add(frame.id);
      }),
    );
    return listed;
  }

  private async released(): Promise<Result<void, BrowserFailure>> {
    await Promise.all(
      [...this.registered].map(([sessionId, identifier]) => this.unregister(sessionId, identifier)),
    );
    await Promise.all(
      this.host.sessions().map((sessionId) => this.listening(sessionId, this.releasing)),
    );
    await this.releaseFrames();
    await this.closed(this.releasing);
    await this.detached();
    return Ok(undefined);
  }

  /**
   * Releases every frame there is, and then, where the script was sent, those that could not be: a page that shows a
   * dialog is neither listed nor entered, and runs what it was sent once the dialog is closed.
   */
  private async releaseFrames(): Promise<void> {
    const expression = this.scripts.release;
    const released = new Set<string>();
    await Promise.all(
      (await this.frames()).map(async (frame) => {
        const [, failure] = await this.run(frame, expression, this.releasing);
        if (!failure) released.add(frame.id);
      }),
    );
    await Promise.all(
      [...this.scripted]
        .filter(([frameId]) => !released.has(frameId))
        .map(([, { sessionId, uniqueContextId }]) =>
          this.host.send('Runtime.evaluate', { expression, uniqueContextId }, sessionId, true),
        ),
    );
  }

  private async unregister(sessionId: string, identifier: string): Promise<void> {
    await this.host.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, sessionId);
  }

  /** A followed browser is attached to the frames of other sites no longer than a hold needs. */
  private async detached(): Promise<void> {
    if (!this.host.followed) return;
    // The frames' own sessions first: the page's ends them.
    for (const sessionId of [...this.host.sessions()].reverse()) {
      // Asked before each: a hold that began while one was waited for needs the rest, and this one's too.
      if (this.host.othersHold(this)) return;
      await this.host.send(
        'Target.setAutoAttach',
        { autoAttach: false, waitForDebuggerOnStart: false, flatten: true },
        sessionId,
      );
    }
  }

  /** What holding asks of Chrome: nothing more once the hold is given up. */
  private readonly arming: Send = async (method, params, sessionId) =>
    this.over
      ? Fail(new BrowserFailure('The hold was given up.'))
      : this.host.send(method, params, sessionId);

  private readonly releasing: Send = (method, params, sessionId) =>
    this.host.send(method, params, sessionId);

  /** Registers for new documents before the frames there are now, once for each session. */
  private async opened(sessionId: string): Promise<void> {
    if (this.host.followed)
      await this.answered(sessionId, [this.attaching(sessionId, this.arming)]);
    if (!this.registered.has(sessionId)) await this.register(sessionId);
    await this.listening(sessionId, this.arming);
  }

  private attaching(sessionId: string, send: Send): ReturnType<Send> {
    return send(
      'Target.setAutoAttach',
      // One that joins waits at its start until it is let go on, so its script is in before its document runs.
      // Frames alone: a worker that waited could be left so by a tab that closes before it is let go on.
      {
        autoAttach: true,
        waitForDebuggerOnStart: true,
        flatten: true,
        filter: [{ type: 'iframe' }],
      },
      sessionId,
    );
  }

  /** Chrome tells of the office's worlds, and gives them what says things to the office, only while Runtime is on. */
  private async listening(sessionId: string, send: Send): Promise<void> {
    // Turning Runtime on has Chrome send the page logs it kept: they are let go of first. All are sent at once, which
    // Chrome takes in order: a frame held at its start is let go on before it answers.
    await Promise.all([
      send('Runtime.discardConsoleEntries', {}, sessionId),
      send('Runtime.enable', {}, sessionId),
      send(
        'Runtime.addBinding',
        { name: this.scripts.says, executionContextName: OFFICE_WORLD },
        sessionId,
      ),
    ]);
  }

  private async closed(send: Send): Promise<void> {
    await Promise.all(
      this.host.sessions().map((sessionId) => send('Runtime.disable', {}, sessionId)),
    );
  }

  /** Every frame of the page, each after the one that holds it. */
  private async frames(): Promise<Frame[]> {
    const trees = await Promise.all(
      this.host.sessions().map(async (sessionId) => {
        const [tree] = await this.host.send('Page.getFrameTree', {}, sessionId);
        return this.listed(this.fields.record(tree ?? {}, 'frameTree'), sessionId);
      }),
    );
    return trees.flat();
  }

  private listed(tree: Fields, sessionId: string): Frame[] {
    const frame = this.fields.record(tree, 'frame');
    const id = this.fields.text(frame, 'id');
    if (!id) return [];
    return [
      { id, parentId: this.fields.text(frame, 'parentId'), sessionId },
      ...this.fields.list(tree, 'childFrames').flatMap((child) => this.listed(child, sessionId)),
    ];
  }

  private async scriptFor(frame: Frame, within: Set<string>): Promise<string> {
    if (frame.id === this.host.pageId) return this.scripts.top;
    const inner = this.scripts.within;
    if (!inner) return this.scripts.other;
    const inside =
      within.has(frame.parentId) ||
      (frame.parentId === this.host.pageId && (await this.owns(frame, inner.owner)));
    if (!inside) return this.scripts.other;
    within.add(frame.id);
    return inner.script;
  }

  /** Whether a frame's element, in the main frame, is the one `owner` looks for. */
  private async owns(frame: Frame, owner: string): Promise<boolean> {
    const top = this.host.sessions()[0]!;
    const send = async (method: string, params: Fields) =>
      (await this.arming(method, params, top))[0] ?? {};
    const element = await send('DOM.getFrameOwner', { frameId: frame.id });
    const world = await send('Page.createIsolatedWorld', {
      frameId: this.host.pageId,
      worldName: OFFICE_WORLD,
    });
    const resolved = await send('DOM.resolveNode', {
      backendNodeId: this.fields.number(element, 'backendNodeId'),
      executionContextId: this.fields.number(world, 'executionContextId'),
      objectGroup: OBJECTS,
    });
    const answer = await send('Runtime.callFunctionOn', {
      objectId: this.fields.text(this.fields.record(resolved, 'object'), 'objectId'),
      functionDeclaration: owner,
      returnByValue: true,
    });
    await send('Runtime.releaseObjectGroup', { objectGroup: OBJECTS });
    return this.fields.record(answer, 'result').value === true;
  }

  private async run(
    frame: Frame,
    script: string,
    send: Send,
  ): Promise<Result<void, BrowserFailure>> {
    // Makes the world where there is none yet, as in a frame whose document runs no script.
    const [, unmade] = await send(
      'Page.createIsolatedWorld',
      { frameId: frame.id, worldName: OFFICE_WORLD },
      frame.sessionId,
    );
    if (unmade) return Fail(unmade);
    const uniqueContextId = this.host.worldOf(frame.id);
    if (!uniqueContextId) return Fail(new BrowserFailure('The page changed while it was held.'));
    // Noted as it is sent: one a dialog leaves unanswered runs all the same once it is closed.
    if (script !== this.scripts.release)
      this.scripted.set(frame.id, { sessionId: frame.sessionId, uniqueContextId });
    const [answer, failure] = await send(
      'Runtime.evaluate',
      { expression: script, uniqueContextId },
      frame.sessionId,
    );
    if (failure) return Fail(failure);
    // Chrome answers a script that threw as it answers one that ran.
    return 'exceptionDetails' in answer ? Fail(UNHELD) : Ok(undefined);
  }

  private async inTime(
    work: Promise<Result<void, BrowserFailure>>,
  ): Promise<Result<void, BrowserFailure>> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<Result<void, BrowserFailure>>((resolve) => {
      timer = setTimeout(() => resolve(Fail(new PageNotAnsweringFailure())), ARM_LIMIT_MS);
    });
    const result = await Promise.race([work, limit]);
    clearTimeout(timer);
    return result;
  }
}
