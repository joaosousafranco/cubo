/// <reference lib="dom" />
import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';

import type { FrameScripts } from '../../../domain/models/Browser';
import { PageStartScript } from '../../../domain/ports/PageStartScript';

/** How long a hold lasts at most: a tab takes keys again whatever became of its release. */
export const HOLD_MS = 5000;

/**
 * The steps text is held for, one after another, `HOLD_MS` in all. Text is stamped when the page handles it, not when it
 * was sent, so it is held until the release, and a page too busy to handle it uses up one step, not the time.
 */
export const HOLD_STEPS = 20;

/**
 * Where no step ever runs, as in a frame that runs no script, text is held this long past the hold's time at most, so a
 * frame that missed its release takes text again.
 */
export const UNSTEPPED_MS = 60_000;

/** The name the guard calls to tell the office what became of a key; only the office's world has it. */
const SAYS = 'cuboSaid';

/** The element a key was approved for, by the name its read gave it; the page itself; or a frame, with all in it. */
export type KeyTarget =
  { readonly identity: string } | { readonly page: true } | { readonly frame: string };

/** What was seen of a key: the approved element received it, something of it was held back from another. */
export type KeySeen = { readonly received: boolean; readonly heldBack: boolean };

export type KeyHold = {
  /** The scripts of the hold, whose time starts now: asked for as the page is about to take them. */
  scripts(): FrameScripts;
  /** Most of the time is left, so what is sent now arrives within it. */
  lasting(): boolean;
  /** Takes what a frame's guard says. */
  heard(said: string): void;
  seen(): KeySeen;
};

type Command =
  | { readonly do: 'listen' }
  | {
      readonly do: 'arm';
      readonly id: string;
      /** When the hold ends, on the clock: a document made later is not held. */
      readonly deadline: number;
      /** How long each step of the text's hold takes, and how many there are. */
      readonly step: number;
      readonly steps: number;
      readonly unstepped: number;
      readonly identity?: string;
      readonly page?: true;
      readonly all?: true;
    }
  | { readonly do: 'release'; readonly id: string };

/**
 * Keeps a key on its way from reaching anything but what was approved: in each frame, in the office's own world, the
 * browser's key events for another target are cancelled before the page hears them.
 */
@Injectable()
export class KeyGuard extends PageStartScript {
  get atStart(): string {
    return this.script({ do: 'listen' });
  }

  hold(target: KeyTarget): KeyHold {
    const id = randomUUID();
    const heard = new Set<string>();
    let deadline = 0;
    return {
      scripts: () => {
        deadline = Date.now() + HOLD_MS;
        return this.held(id, deadline, target);
      },
      lasting: () => deadline - Date.now() > HOLD_MS / 2,
      heard: (said) => {
        const kind = ['got', 'held'].find(
          (each) => said === JSON.stringify({ hold: id, kind: each }),
        );
        if (kind) heard.add(kind);
      },
      seen: () => ({ received: heard.has('got'), heldBack: heard.has('held') }),
    };
  }

  private held(id: string, deadline: number, target: KeyTarget): FrameScripts {
    const arm = {
      do: 'arm',
      id,
      deadline,
      step: HOLD_MS / HOLD_STEPS,
      steps: HOLD_STEPS,
      unstepped: UNSTEPPED_MS,
    } as const;
    const owner = (name: string) =>
      `function () { return globalThis.cuboKnown?.get(this) === ${JSON.stringify(name)}; }`;
    return {
      says: SAYS,
      top: this.script({
        ...arm,
        ...('identity' in target ? { identity: target.identity } : {}),
        ...('page' in target ? { page: true } : {}),
      }),
      other: this.script(arm),
      ...('frame' in target
        ? { within: { owner: owner(target.frame), script: this.script({ ...arm, all: true }) } }
        : {}),
      release: this.script({ do: 'release', id }),
    };
  }

  private script(command: Command): string {
    return `(${this.inPage.toString()})(${JSON.stringify(command)}, ${JSON.stringify(SAYS)})`;
  }

  /**
   * Runs in a frame of the floor browser's page, so it is sent as its own source text: it uses nothing from outside
   * itself. Its listeners are added once, at the start of the document where the office started the browser, so they
   * hear a key before the page's own do.
   */
  readonly inPage = (command: Command, says: string): void => {
    type Hold = Extract<Command, { do: 'arm' }> & {
      readonly until: number;
      readonly told: Set<string>;
      pressed: boolean;
      /** The steps the text is still held for. */
      left: number;
    };
    type World = { hold: Hold | undefined; readonly listen: () => void };

    const make = (): World => {
      const tell = (hold: Hold, kind: 'got' | 'held') => {
        const say: unknown = Reflect.get(globalThis, says);
        if (hold.told.has(kind) || typeof say !== 'function') return;
        hold.told.add(kind);
        say(JSON.stringify({ hold: hold.id, kind }));
      };
      const approved = (hold: Hold, target: unknown): boolean => {
        if (hold.all) return true;
        if (hold.page) return target === document.body || target === document.documentElement;
        const names: unknown = Reflect.get(globalThis, 'cuboKnown');
        return (
          hold.identity !== undefined &&
          names instanceof WeakMap &&
          target instanceof Element &&
          names.get(target) === hold.identity
        );
      };
      const hear = (event: Event) => {
        const { hold } = world;
        if (!event.isTrusted || !hold) return;
        // A key by its own time: one made within the hold is held however late the page gets to it. Text by the steps.
        const over =
          event.type === 'beforeinput'
            ? hold.left === 0 ||
              (hold.left === hold.steps && event.timeStamp > hold.until + hold.unstepped)
            : event.timeStamp > hold.until;
        if (over) return;
        // A key comes up where its press passed, wherever the press took the focus.
        if (event.type === 'keyup' && hold.pressed) return;
        // Exactly the element: inside an approved dialog is not the dialog.
        if (approved(hold, event.composedPath()[0])) {
          if (event.type === 'keydown') hold.pressed = true;
          if (event.type === 'keydown' || event.type === 'beforeinput') tell(hold, 'got');
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        tell(hold, 'held');
      };
      const listen = () => {
        for (const type of ['keydown', 'keypress', 'beforeinput', 'keyup'])
          addEventListener(type, hear, true);
        // A document that reopens itself drops its listeners; its new content is seen before the next event is. The
        // world can be older than its document, so whichever is there now is watched.
        watcher.observe(document, { childList: true });
      };
      const watcher: MutationObserver = new MutationObserver(() => listen());
      return { hold: undefined, listen };
    };

    // Its own property alone: an element of the page named so is answered for too, from the window's prototype.
    const kept: World | undefined = Object.hasOwn(globalThis, 'cuboKeys')
      ? Reflect.get(globalThis, 'cuboKeys')
      : undefined;
    const world = kept ?? make();
    Reflect.set(globalThis, 'cuboKeys', world);
    // Added again each time: the same listener stays where it was, and one that was dropped comes back.
    world.listen();
    if (command.do === 'arm') {
      const left = command.deadline - Date.now();
      const hold: Hold | undefined =
        left > 0
          ? {
              ...command,
              until: performance.now() + left,
              told: new Set(),
              pressed: false,
              left: command.steps,
            }
          : undefined;
      world.hold = hold;
      const step = () => {
        if (!hold || world.hold !== hold) return;
        hold.left -= 1;
        if (hold.left > 0) setTimeout(step, command.step);
      };
      setTimeout(step, command.step);
    }
    if (command.do === 'release' && world.hold?.id === command.id) world.hold = undefined;
  };
}
