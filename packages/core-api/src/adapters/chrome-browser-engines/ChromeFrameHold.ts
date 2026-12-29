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

/** What a hold needs of its page. */
export type FrameHost = {
  /** The page's target, which its main frame shares the id of. */
  readonly pageId: string;
  /** In a browser that is only followed, the frames of other sites are attached to only for a hold. */
  readonly followed: boolean;
  send(method: string, params: Fields, sessionId: string): Promise<Result<Fields, BrowserFailure>>;
  /** The page's own session first, then those of its frames from other sites. */
  sessions(): readonly string[];
  /** The unique id of the office's world in a frame, as Chrome last told of it. */
  worldOf(frameId: string): string | undefined;
};

type Frame = { readonly id: string; readonly parentId: string; readonly sessionId: string };

/**
 * Runs `FrameScripts` in every frame of a page, of other sites too, and in each document made until released. A frame
 * that leaves meanwhile is passed over; the main frame must take its script.
 */
export class ChromeFrameHold {
  /** The script registered for new documents, by session. */
  private readonly registered = new Map<string, string>();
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
    return Ok({ release: () => this.release() });
  }

  /** A frame of another site that appeared: held, like any new document, before it runs. */
  async join(sessionId: string): Promise<void> {
    if (this.over) return;
    // Kept at once, so the same session is not registered again while Chrome answers.
    this.registered.set(sessionId, '');
    const [added] = await this.host.send(
      'Page.addScriptToEvaluateOnNewDocument',
      { source: this.scripts.other, worldName: OFFICE_WORLD },
      sessionId,
    );
    this.registered.set(sessionId, this.fields.text(added ?? {}, 'identifier'));
  }

  private async release(): Promise<void> {
    if (this.over) return;
    this.over = true;
    await this.inTime(this.released());
  }

  private async armed(): Promise<Result<void, BrowserFailure>> {
    const held = new Set<string>();
    const within = new Set<string>();
    const refused = new Map<string, BrowserFailure>();
    let listed: Frame[] = [];
    // Listed again after: a frame made meanwhile has the script for new documents, not yet what the main frame does.
    for (let pass = 0; pass < 2; pass += 1) listed = await this.sweep(held, within, refused);
    if (!held.has(this.host.pageId))
      return Fail(
        refused.get(this.host.pageId) ?? new BrowserFailure('The page changed while it was held.'),
      );
    // One that is gone when listed once more needs no hold; one that is still there and took none fails it.
    if (listed.some((frame) => !held.has(frame.id))) {
      if ((await this.frames()).some((frame) => !held.has(frame.id)))
        return Fail(new BrowserFailure('A frame of the page could not be held.'));
    }
    await this.closed();
    return Ok(undefined);
  }

  /** Runs its script in each frame that has not taken one, noting those that did; gives the frames there are. */
  private async sweep(
    held: Set<string>,
    within: Set<string>,
    refused: Map<string, BrowserFailure>,
  ): Promise<Frame[]> {
    await Promise.all(this.host.sessions().map((sessionId) => this.opened(sessionId)));
    const listed = await this.frames();
    const scripted: [Frame, string][] = [];
    for (const frame of listed) {
      if (!held.has(frame.id)) scripted.push([frame, await this.scriptFor(frame, within)]);
    }
    await Promise.all(
      scripted.map(async ([frame, script]) => {
        const [, failure] = await this.run(frame, script);
        if (failure) refused.set(frame.id, failure);
        else held.add(frame.id);
      }),
    );
    return listed;
  }

  private async released(): Promise<Result<void, BrowserFailure>> {
    await Promise.all(
      [...this.registered].map(([sessionId, identifier]) =>
        this.host.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, sessionId),
      ),
    );
    await Promise.all(this.host.sessions().map((sessionId) => this.listening(sessionId)));
    const frames = await this.frames();
    await Promise.all(frames.map((frame) => this.run(frame, this.scripts.release)));
    await this.closed();
    return Ok(undefined);
  }

  /** Registers for new documents before the frames there are now, once for each session. */
  private async opened(sessionId: string): Promise<void> {
    if (this.host.followed) {
      await this.host.send(
        'Target.setAutoAttach',
        { autoAttach: true, waitForDebuggerOnStart: false, flatten: true },
        sessionId,
      );
    }
    if (!this.registered.has(sessionId)) await this.join(sessionId);
    await this.listening(sessionId);
  }

  /** Chrome tells of the office's worlds, and gives them what says things to the office, only while Runtime is on. */
  private async listening(sessionId: string): Promise<void> {
    await this.host.send('Runtime.enable', {}, sessionId);
    await this.host.send(
      'Runtime.addBinding',
      { name: this.scripts.says, executionContextName: OFFICE_WORLD },
      sessionId,
    );
  }

  private async closed(): Promise<void> {
    await Promise.all(
      this.host.sessions().map((sessionId) => this.host.send('Runtime.disable', {}, sessionId)),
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
      (await this.host.send(method, params, top))[0] ?? {};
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

  private async run(frame: Frame, script: string): Promise<Result<void, BrowserFailure>> {
    // Makes the world where there is none yet, as in a frame whose document runs no script.
    const [, unmade] = await this.host.send(
      'Page.createIsolatedWorld',
      { frameId: frame.id, worldName: OFFICE_WORLD },
      frame.sessionId,
    );
    if (unmade) return Fail(unmade);
    const uniqueContextId = this.host.worldOf(frame.id);
    if (!uniqueContextId) return Fail(new BrowserFailure('The page changed while it was held.'));
    const [, failure] = await this.host.send(
      'Runtime.evaluate',
      { expression: script, uniqueContextId },
      frame.sessionId,
    );
    return failure ? Fail(failure) : Ok(undefined);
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
