import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { ToolRefusal } from '../office-tool/OfficeTool';

/** How often one action is asked about while the page keeps changing what it would act on. */
const MAX_ASKS = 3;
/** The reason a read gives for what lies over an element, followed by which element it is. */
const COVERED = 'covered:';
const KEPT_CHANGING =
  'The page kept changing what this would act on, so it was not done. Do not try this action again; tell the user.';

/** What an element shows and where it leads, apart from the label the page gave it. */
export type Seen = {
  readonly text?: string | undefined;
  readonly link?: string | undefined;
  readonly form?: string | undefined;
  readonly control?: string | undefined;
};

/** What an element is, says and leads to, as read on the page at one moment. */
export type Read = Seen & {
  readonly url?: string | undefined;
  readonly label?: string | undefined;
  readonly unread?: readonly string[] | undefined;
};

export type Point = Read & {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly scrolled: { readonly x: number; readonly y: number };
  readonly focused?: boolean | undefined;
  readonly blocked?: boolean | undefined;
  readonly landed?: boolean | undefined;
  readonly strayed?: boolean | undefined;
  readonly shifted?: boolean | undefined;
  readonly fingerprint?: string | undefined;
  readonly fillable?: boolean | undefined;
  readonly identity?: string | undefined;
  /** What has the focus inside the element, when that is not the element. */
  readonly holder?: string | undefined;
  /** The element holds a document of its own, as a frame does. */
  readonly embeds?: boolean | undefined;
  readonly content?: string | undefined;
  readonly holds?: boolean | undefined;
};

/** How a press stands, the button still down. */
export type Press = {
  /** The page was zoomed and moved aside since the last look. */
  readonly shifted: boolean;
  /** The release still reaches what was approved. */
  readonly reaches: boolean;
  /** Something lies over the element. */
  readonly under: boolean;
  /** The press landed on the element, and the only change is what now lies over it. */
  readonly cameOver: boolean;
  /** The press landed on the element. */
  readonly onIt: boolean;
};

/** Judges whether what is on a page now is still what was approved. */
@Injectable()
export class ActionJudge {
  /**
   * An approved action is judged again as it lands: what it acts on is read once more and, when that is not what was
   * approved, asked about again, a few times at most. Answers what it was last read to be, to act on.
   */
  landed<T, S extends T>(
    approved: T,
    read: (on: T) => Promise<Result<T, ToolRefusal>>,
    same: (on: T, now: T) => now is S,
    askAgain: (now: T) => Promise<Result<void, ToolRefusal>>,
  ): Promise<Result<S, ToolRefusal>>;
  landed<T>(
    approved: T,
    read: (on: T) => Promise<Result<T, ToolRefusal>>,
    same: (on: T, now: T) => boolean,
    askAgain: (now: T) => Promise<Result<void, ToolRefusal>>,
  ): Promise<Result<T, ToolRefusal>>;
  async landed<T>(
    approved: T,
    read: (on: T) => Promise<Result<T, ToolRefusal>>,
    same: (on: T, now: T) => boolean,
    askAgain: (now: T) => Promise<Result<void, ToolRefusal>>,
  ): Promise<Result<T, ToolRefusal>> {
    let on = approved;
    for (let asks = 1; ; asks += 1) {
      const [now, unreadable] = await read(on);
      if (unreadable) return Fail(unreadable);
      if (same(on, now)) return Ok(now);
      if (asks === MAX_ASKS) return Fail(new ToolRefusal(KEPT_CHANGING));
      on = now;
      const [, denied] = await askAgain(on);
      if (denied) return Fail(denied);
    }
  }

  /** Whether two reads show the same element doing the same thing on the same page, wherever it now is on screen. */
  sameRead(approved: Read, now: Read): boolean {
    const words = ({ label, text }: Read) => JSON.stringify([label, text]);
    return words(approved) === words(now) && this.sameRoute(approved, now);
  }

  /** Whether two reads would send the same things to the same places. */
  sameRoute(approved: Read, now: Read): boolean {
    const route = ({ url, link, form, control, unread }: Read) =>
      JSON.stringify([url, link, form, control, unread ?? []]);
    return route(approved) === route(now);
  }

  /**
   * A press judged while the button is down, by what is at its point now: whether the release still reaches what was
   * approved, or only something came over an element the press landed on.
   */
  press(target: Point, now: Point | undefined): Press {
    // Zoomed and moved since the last look, the button would be let go elsewhere than it was pressed.
    const shifted = now?.shifted === true;
    const reaches =
      now !== undefined && !shifted && !now.strayed && !now.blocked && this.sameRoute(target, now);
    const under = now !== undefined && this.covered(now);
    const cameOver =
      !reaches &&
      !shifted &&
      now?.landed === true &&
      !now.blocked &&
      this.sameRoute(this.uncovered(target, under), this.uncovered(now, under));
    return { shifted, reaches, under, cameOver, onIt: now?.landed === true };
  }

  private covered(read: Read): boolean {
    return read.unread?.some((why) => why.startsWith(COVERED)) === true;
  }

  /**
   * A read without what lies over the element. Under a layer (`layered`, or one of its own) the browser answers for the
   * layer at that point, so what it says is closed there is the layer's and not the element's.
   */
  private uncovered(read: Read, layered: boolean): Read {
    const layer = layered || this.covered(read);
    return {
      ...read,
      unread: read.unread?.filter(
        (why) => !why.startsWith(COVERED) && !(layer && why === 'closed'),
      ),
    };
  }
}
