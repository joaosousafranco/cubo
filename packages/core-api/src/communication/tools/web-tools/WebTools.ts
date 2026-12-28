import { Fail, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Browser, type BrowserInput, type BrowserTab } from '../../../domain/models/Browser';
import { BrowserFailure } from '../../../domain/models/BrowserFailure';
import type { BrowserTabNotFoundFailure } from '../../../domain/models/BrowserTabNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  FILE_ADDRESS_REFUSAL,
  OFFICE_ADDRESS_REFUSAL,
  OfficeAddresses,
} from '../../../domain/models/OfficeAddresses';
import { MAX_REVIEW_INPUT } from '../../../domain/models/RuleReviewPolicy';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorBrowsers } from '../../../domain/services/floor-browsers/FloorBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type LiveAction,
  TaskTerminalAccess,
  type TerminalSeat,
} from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import { LimitRefusal } from '../office-tool/LimitRefusal';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type PageCommand, PageScripts } from './PageScripts';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WebKeys } from './WebKeys';

/** How long a tool waits at most for a page to finish loading after it acted on it. */
const SETTLE_TRIES = 20;
/** How often a tool looks at the page while it waits. */
export const POLL_MS = 250;
const TEXT_LIMIT = 20000;
const FIND_LIMIT = 30;

const tab = z
  .number()
  .int()
  .min(1)
  .optional()
  .describe('The tab number, as web_tabs shows it; your last tab if left out.');
const ref = z
  .number()
  .int()
  .min(1)
  .describe('The element’s number, [ref=N], from web_snapshot or web_find.');

const pageShape = z.object({ title: z.string(), url: z.string() });
const textShape = pageShape.extend({ text: z.string() });
const foundShape = pageShape.extend({ lines: z.array(z.string()) });
/** What an element shows and where it leads, apart from the label the page gave it. */
const seenShape = {
  text: z.string().optional(),
  link: z.string().optional(),
  form: z.string().optional(),
};
const pointShape = z.union([
  z.object({ found: z.literal(false) }),
  z.object({
    found: z.literal(true),
    label: z.string(),
    x: z.number(),
    y: z.number(),
    visible: z.boolean(),
    unread: z.boolean().optional(),
    ...seenShape,
  }),
]);
const focusShape = z.object({ found: z.boolean(), editable: z.boolean() });
const focusedShape = z.object({
  label: z.string(),
  unread: z.boolean().optional(),
  ...seenShape,
});
const selectShape = z.object({
  found: z.boolean(),
  chosen: z.array(z.string()),
  missing: z.array(z.string()),
});

type Seen = { readonly [Field in keyof typeof seenShape]?: string | undefined };

type Point = Seen & {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly unread?: boolean | undefined;
};

/**
 * The floor browser for agents, Playwright-like: the same tabs the user watches live in the dock. Reading a page,
 * its snapshot, finding on it, waiting and screenshots change nothing and need no approval; opening, going, clicking,
 * typing, pressing, choosing, running scripts and closing ask the user first, unless the task's run mode allows it.
 */
@Injectable()
export class WebTools extends ToolFamily {
  /** Each task's current tab. */
  private readonly current = new Map<string, string>();

  constructor(
    private readonly browsers: FloorBrowsers,
    private readonly access: TaskTerminalAccess,
    private readonly scripts: PageScripts,
    private readonly keys: WebKeys,
    private readonly office: OfficeAddresses,
    private readonly browser: Browser,
  ) {
    super();
  }

  /** One line per tab, as web_tabs answers; the caller's own last tab is marked. */
  describeBrowserTabs(tabs: readonly BrowserTab[], mine: string | undefined): string {
    if (tabs.length === 0) return 'No browser tabs are open on this floor. Open one with web_open.';
    const lines = tabs.map((t) => {
      const who = t.openedBy.kind === 'you' ? 'the user' : t.openedBy.name;
      return `${t.number}. ${t.title} — ${t.url}, opened by ${who}${t.id === mine ? ' (your current tab)' : ''}`;
    });
    return `Browser tabs on this floor:\n${lines.join('\n')}`;
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'web_tabs',
        description:
          'The floor browser’s tabs: number, title, address, who opened it. The user watches these tabs live in the side ' +
          'pane, each tagged with the name of whoever opened it, and sign-ins last between tasks.',
        input: z.object({}),
        run: async ({ taskId }) => {
          const [seat, refusal] = await this.seated(taskId);
          return refusal
            ? Fail(refusal)
            : Ok(
                this.describeBrowserTabs(
                  this.browsers.list(seat.floorId),
                  this.current.get(taskId),
                ),
              );
        },
      }),
      this.define({
        name: 'web_open',
        description:
          'Opens a new tab on the floor browser, at `url` or a blank page, and makes it your current tab. The user watches ' +
          'it live in the side pane, tagged with your name. Open as many tabs as the work needs. An address without a ' +
          'scheme gets https (http for localhost); words that are not an address are searched for.',
        input: z.object({ url: z.string().max(4000).optional().describe('Where to go.') }),
        run: async ({ taskId }, { url }) => {
          const [seat, refusal] = await this.seated(taskId);
          if (refusal) return Fail(refusal);
          if (url && this.reachesOffice(url)) return Fail(new ToolRefusal(OFFICE_ADDRESS_REFUSAL));
          if (url && this.readsFiles(url)) return Fail(new ToolRefusal(FILE_ADDRESS_REFUSAL));
          const [, denied] = await this.allowed(
            taskId,
            'Open a browser tab',
            url || 'A blank page',
            { tool: 'web_open', input: { address: url || 'A blank page' } },
          );
          if (denied) return Fail(denied);
          const [opened, failure] = await this.browsers.start(
            seat.floorId,
            { kind: 'agent', taskId, name: seat.name },
            url ?? '',
          );
          if (failure) {
            const why = isFailure(BrowserFailure)(failure) ? failure.message : 'the floor is gone';
            return Fail(new ToolRefusal(`The floor browser could not open a tab: ${why}`));
          }
          this.current.set(taskId, opened.id);
          return Ok(`Opened tab ${opened.number}. ${await this.settled(opened)}`);
        },
      }),
      this.define({
        name: 'web_go',
        description:
          'Goes to `url` in a tab, or "back", "forward" or "reload", and waits for the page to load.',
        input: z.object({
          url: z.string().min(1).max(4000).describe('An address, or back, forward or reload.'),
          tab,
        }),
        run: async ({ taskId }, { url, tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          if (this.reachesOffice(url)) return Fail(new ToolRefusal(OFFICE_ADDRESS_REFUSAL));
          if (this.readsFiles(url)) return Fail(new ToolRefusal(FILE_ADDRESS_REFUSAL));
          const [, denied] = await this.allowed(
            taskId,
            `Go to an address in browser tab ${open.number}`,
            url,
            { tool: 'web_go', input: { address: open.url, to: url } },
          );
          if (denied) return Fail(denied);
          const step = url.trim().toLowerCase();
          const [, failure] =
            step === 'back'
              ? await this.browsers.back(open.id)
              : step === 'forward'
                ? await this.browsers.forward(open.id)
                : step === 'reload'
                  ? await this.browsers.reload(open.id)
                  : await this.browsers.navigate(open.id, url);
          return failure ? Fail(this.refused(failure)) : Ok(await this.settled(open));
        },
      }),
      this.define({
        name: 'web_read',
        description:
          'A tab’s page as plain text, as a reader sees it: the quickest way to learn what a page says.',
        input: z.object({ tab }),
        run: async ({ taskId }, { tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [page, failure] = await this.ask(
            open,
            { do: 'read', limit: TEXT_LIMIT },
            textShape,
          );
          return failure
            ? Fail(failure)
            : Ok(`# ${page.title}\n${page.url}\n\n${page.text || '(the page shows no text)'}`);
        },
      }),
      this.define({
        name: 'web_snapshot',
        description:
          'A tab’s page as an outline: text, headings, and every link, button and field with a number, [ref=N], to use ' +
          'with web_click, web_type, web_select and web_hover. Numbers change with each snapshot; take a new one after ' +
          'the page changes.',
        input: z.object({ tab }),
        run: async ({ taskId }, { tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [page, failure] = await this.ask(
            open,
            { do: 'snapshot', limit: TEXT_LIMIT },
            textShape,
          );
          return failure
            ? Fail(failure)
            : Ok(`# ${page.title}\n${page.url}\n\n${page.text || '(the page is empty)'}`);
        },
      }),
      this.define({
        name: 'web_find',
        description:
          'Finds elements whose text, label or value has `text` (any case), each with its [ref=N]; quicker than a ' +
          'whole snapshot on a long page.',
        input: z.object({ text: z.string().min(1).max(500).describe('What to look for.'), tab }),
        run: async ({ taskId }, { text, tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [page, failure] = await this.ask(
            open,
            { do: 'find', text, limit: FIND_LIMIT },
            foundShape,
          );
          if (failure) return Fail(failure);
          return Ok(
            page.lines.length > 0 ? page.lines.join('\n') : `Nothing on ${page.url} has "${text}".`,
          );
        },
      }),
      this.define({
        name: 'web_click',
        description:
          'Clicks an element by its [ref=N] (twice with `double`), then waits for the page to settle.',
        input: z.object({ ref, double: z.boolean().optional().describe('A double click.'), tab }),
        run: async ({ taskId }, { ref: at, double, tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [point, missing] = await this.pointed(open, at);
          if (missing) return Fail(missing);
          const [, denied] = await this.allowed(
            taskId,
            `Click in browser tab ${open.number}`,
            point.label,
            {
              tool: 'web_click',
              input: {
                address: open.url,
                label: point.label,
                ...this.seenFields(point),
                double: double === true,
              },
              ...this.unreadOf(point),
            },
          );
          if (denied) return Fail(denied);
          const [, failure] = await this.inputs(open, this.clicks(point, double ? 2 : 1));
          return failure
            ? Fail(failure)
            : Ok(`Clicked ${point.label}. ${await this.settled(open)}`);
        },
      }),
      this.define({
        name: 'web_hover',
        description:
          'Moves the pointer over an element by its [ref=N]: to open a menu or show a tooltip.',
        input: z.object({ ref, tab }),
        run: async ({ taskId }, { ref: at, tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [point, missing] = await this.pointed(open, at);
          if (missing) return Fail(missing);
          const [, failure] = await this.inputs(open, this.clicks(point, 0));
          return failure ? Fail(failure) : Ok(`The pointer is over ${point.label}.`);
        },
      }),
      this.define({
        name: 'web_type',
        description:
          'Types `text` into a field by its [ref=N], replacing what it held unless `append`; with `submit` it presses ' +
          'Enter after.',
        input: z.object({
          ref,
          text: z.string().max(10000).describe('What to type.'),
          append: z.boolean().optional().describe('Keep what the field holds and type after it.'),
          submit: z.boolean().optional().describe('Press Enter after typing.'),
          tab,
        }),
        run: async ({ taskId }, { ref: at, text, append, submit, tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [point, missing] = await this.pointed(open, at);
          if (missing) return Fail(missing);
          const [, denied] = await this.allowed(
            taskId,
            `Type in browser tab ${open.number}`,
            `${point.label}: ${text}`,
            {
              tool: 'web_type',
              input: {
                address: open.url,
                label: point.label,
                ...this.seenFields(point),
                text,
                append: append === true,
                submit: submit === true,
              },
              ...this.unreadOf(point),
            },
          );
          if (denied) return Fail(denied);
          const [focus, unfocused] = await this.ask(
            open,
            { do: 'focus', ref: at, clear: !append },
            focusShape,
          );
          if (unfocused) return Fail(unfocused);
          if (!focus.found || !focus.editable)
            return Fail(new ToolRefusal(`${point.label} is not a field to type in.`));
          const typing: BrowserInput[] = text ? [{ kind: 'text', text }] : this.keys.backspace;
          const [, failure] = await this.inputs(open, [
            ...typing,
            ...(submit ? this.keys.enter : []),
          ]);
          if (failure) return Fail(failure);
          return Ok(
            submit
              ? `Typed into ${point.label} and pressed Enter. ${await this.settled(open)}`
              : `Typed into ${point.label}.`,
          );
        },
      }),
      this.define({
        name: 'web_press',
        description:
          'Presses a key on the page where its focus is: Enter, Tab, Escape, Backspace, Delete, ArrowUp, ArrowDown, ' +
          'ArrowLeft, ArrowRight, Home, End, PageUp, PageDown, Space, F1–F12 or one character, with modifiers such as ' +
          'Control+a or Shift+Tab.',
        input: z.object({
          key: z.string().min(1).max(40).describe('The key or combination.'),
          tab,
        }),
        run: async ({ taskId }, { key, tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const strokes = this.keys.keyStrokes(key);
          if (!strokes) return Fail(new ToolRefusal(`"${key}" is not a key web_press knows.`));
          const [focused, unknown] = await this.ask(
            open,
            { do: 'focused', limit: MAX_REVIEW_INPUT },
            focusedShape,
          );
          const [, denied] = await this.allowed(
            taskId,
            `Press a key in browser tab ${open.number}`,
            key,
            {
              tool: 'web_press',
              input: {
                address: open.url,
                key,
                ...(focused ? { focus: focused.label, ...this.seenFields(focused) } : {}),
              },
              ...(unknown || focused.unread ? { unread: true } : {}),
            },
          );
          if (denied) return Fail(denied);
          const [, failure] = await this.inputs(open, strokes);
          return failure ? Fail(failure) : Ok(`Pressed ${key}. ${await this.settled(open)}`);
        },
      }),
      this.define({
        name: 'web_select',
        description:
          'Chooses options, by value or by the text shown, in a drop-down by its [ref=N].',
        input: z.object({
          ref,
          values: z.array(z.string().max(1000)).min(1).max(50).describe('The options to choose.'),
          tab,
        }),
        run: async ({ taskId }, { ref: at, values, tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [point, missing] = await this.pointed(open, at);
          if (missing) return Fail(missing);
          const [, denied] = await this.allowed(
            taskId,
            `Choose in browser tab ${open.number}`,
            `${point.label}: ${values.join(', ')}`,
            {
              tool: 'web_select',
              input: {
                address: open.url,
                label: point.label,
                ...this.seenFields(point),
                values,
              },
              ...this.unreadOf(point),
            },
          );
          if (denied) return Fail(denied);
          const [chosen, failure] = await this.ask(
            open,
            { do: 'select', ref: at, values },
            selectShape,
          );
          if (failure) return Fail(failure);
          if (chosen.chosen.length === 0 && chosen.missing.length === values.length) {
            return Fail(
              new ToolRefusal(`${point.label} has none of those options, or is not a drop-down.`),
            );
          }
          const left = chosen.missing.length > 0 ? ` Not found: ${chosen.missing.join(', ')}.` : '';
          return Ok(`Chosen in ${point.label}: ${chosen.chosen.join(', ')}.${left}`);
        },
      }),
      this.define({
        name: 'web_wait_for',
        description:
          'Waits until `text` is on the page, or until `gone` is no longer on it, for `seconds` at most (default 10, ' +
          'at most 60).',
        input: z.object({
          text: z.string().min(1).max(500).optional().describe('Text to wait for.'),
          gone: z.string().min(1).max(500).optional().describe('Text to wait to disappear.'),
          seconds: z.number().int().min(1).max(60).optional().describe('How long to wait at most.'),
          tab,
        }),
        run: async ({ taskId }, { text, gone, seconds = 10, tab: number }) => {
          const wanted = text ?? gone;
          if (!wanted) return Fail(new ToolRefusal('Say what to wait for: `text` or `gone`.'));
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const tries = Math.ceil((seconds * 1000) / POLL_MS);
          for (let attempt = 0; attempt < tries; attempt += 1) {
            if (attempt > 0) await this.sleep(POLL_MS);
            const [there, failure] = await this.ask(
              open,
              { do: 'contains', text: wanted },
              z.boolean(),
            );
            if (failure) return Fail(failure);
            if (there === (text !== undefined)) {
              return Ok(
                text !== undefined
                  ? `"${text}" is on the page.`
                  : `"${wanted}" is gone from the page.`,
              );
            }
          }
          return Fail(
            new ToolRefusal(
              text !== undefined
                ? `After ${seconds} seconds, "${text}" still is not on the page.`
                : `After ${seconds} seconds, "${wanted}" still is on the page.`,
            ),
          );
        },
      }),
      this.define({
        name: 'web_eval',
        description:
          'Runs a JavaScript expression in the page and answers its value as JSON; a promise is awaited. For what the ' +
          'other tools cannot do.',
        input: z.object({
          expression: z.string().min(1).max(20000).describe('The expression to run.'),
          tab,
        }),
        run: async ({ taskId }, { expression, tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [, denied] = await this.allowed(
            taskId,
            `Run a script in browser tab ${open.number}`,
            expression,
            { tool: 'web_eval', input: { address: open.url, expression } },
          );
          if (denied) return Fail(denied);
          const [value, failure] = await this.browsers.evaluate(open.id, expression);
          return failure ? Fail(this.refused(failure)) : Ok(this.shown(value));
        },
      }),
      this.define({
        name: 'web_screenshot',
        description: 'A picture of what a tab shows now.',
        input: z.object({ tab }),
        run: async ({ taskId }, { tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [image, failure] = await this.browsers.screenshot(open.id);
          return failure
            ? Fail(this.refused(failure))
            : Ok({ text: `A picture of ${this.where(open)}`, image });
        },
      }),
      this.define({
        name: 'web_close',
        description: 'Closes a tab. Never close a tab the user opened unless they asked.',
        input: z.object({ tab }),
        run: async ({ taskId }, { tab: number }) => {
          const [open, refusal] = await this.found(taskId, number);
          if (refusal) return Fail(refusal);
          const [, denied] = await this.allowed(
            taskId,
            `Close browser tab ${open.number}`,
            `${open.title} — ${open.url}`,
            { tool: 'web_close', input: { address: open.url, pageTitle: open.title } },
          );
          if (denied) return Fail(denied);
          this.current.delete(taskId);
          const [, failure] = await this.browsers.close(open.id);
          return failure ? Fail(this.refused(failure)) : Ok(`Closed tab ${open.number}.`);
        },
      }),
    ];
  }

  /** Waits between looks at a page. */
  protected sleep(ms: number): Promise<void> {
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Whether an address, as the agent typed it or as the browser would take it, is the office's own. Only the first hop is
   * checked here: the browser itself refuses what a redirect, a script or a frame leads to.
   */
  private reachesOffice(typed: string): boolean {
    return this.office.refuses(typed) || this.office.refuses(this.browser.addressOf(typed));
  }

  /** Whether an address reads a file of this computer, the office's own folder among them, however it is spelled. */
  private readsFiles(typed: string): boolean {
    let address = this.browser.addressOf(typed);
    // view-source: shows the page of the address after it, nested ones included.
    while (/^\s*view-source:/i.test(address)) address = address.replace(/^\s*view-source:\s*/i, '');
    return URL.parse(address)?.protocol === 'file:';
  }

  private where(open: BrowserTab): string {
    return `tab ${open.number}: ${open.title} — ${open.url}`;
  }

  private shown(value: unknown): string {
    const text = value === undefined ? 'undefined' : JSON.stringify(value, null, 2);
    return text.length > TEXT_LIMIT
      ? `${text.slice(0, TEXT_LIMIT)}\n[… cut at ${TEXT_LIMIT} characters]`
      : text;
  }

  private clicks({ x, y }: Point, count: number): BrowserInput[] {
    const sent: BrowserInput[] = [
      { kind: 'mouse', type: 'mouseMoved', x, y, button: 'none', clickCount: 0, modifiers: 0 },
    ];
    for (let clickCount = 1; clickCount <= count; clickCount += 1) {
      sent.push({
        kind: 'mouse',
        type: 'mousePressed',
        x,
        y,
        button: 'left',
        clickCount,
        modifiers: 0,
      });
      sent.push({
        kind: 'mouse',
        type: 'mouseReleased',
        x,
        y,
        button: 'left',
        clickCount,
        modifiers: 0,
      });
    }
    return sent;
  }

  private async seated(taskId: string): Promise<Result<TerminalSeat, ToolRefusal>> {
    const seat = await this.access.seat(taskId);
    return seat ? Ok(seat) : Fail(new ToolRefusal('This task has no floor browser.'));
  }

  private async found(
    taskId: string,
    number: number | undefined,
  ): Promise<Result<BrowserTab, ToolRefusal>> {
    const [seat, refusal] = await this.seated(taskId);
    if (refusal) return Fail(refusal);
    const tabs = this.browsers.list(seat.floorId);
    const open =
      number === undefined
        ? (tabs.find((t) => t.id === this.current.get(taskId)) ?? tabs.at(-1))
        : this.browsers.numbered(seat.floorId, number);
    if (!open) {
      return Fail(
        new ToolRefusal(
          number === undefined
            ? 'No browser tab is open on this floor. Open one with web_open.'
            : `There is no browser tab ${number}. See web_tabs.`,
        ),
      );
    }
    this.current.set(taskId, open.id);
    return Ok(open);
  }

  /** The page's own words and addresses, each in a field of its own, so that none can pass for another. */
  private seenFields({ text, link, form }: Seen): Readonly<Record<string, string>> {
    return {
      ...(text === undefined ? {} : { elementText: text }),
      ...(link === undefined ? {} : { linkAddress: link }),
      ...(form === undefined ? {} : { formAddress: form }),
    };
  }

  /** Part of what an action on the element would reach could not be read. */
  private unreadOf({ unread }: Point): { readonly unread?: true } {
    return unread ? { unread: true } : {};
  }

  private async allowed(
    taskId: string,
    title: string,
    detail: string,
    live: LiveAction,
  ): Promise<Result<void, ToolRefusal>> {
    const { allowed, limit, unasked } = await this.access.decide(taskId, title, detail, live);
    if (allowed) return Ok(undefined);
    return Fail(
      limit === undefined
        ? new ToolRefusal(unasked ?? 'The user did not allow it. Do not try again unless they ask.')
        : new LimitRefusal(limit),
    );
  }

  private refused(failure: BrowserFailure | BrowserTabNotFoundFailure): ToolRefusal {
    return new ToolRefusal(
      isFailure(BrowserFailure)(failure)
        ? `The browser could not do it: ${failure.message}`
        : 'That tab was closed meanwhile. See web_tabs.',
    );
  }

  private async ask<S extends z.ZodType>(
    open: BrowserTab,
    command: PageCommand,
    shape: S,
  ): Promise<Result<z.output<S>, ToolRefusal>> {
    const [answer, failure] = await this.browsers.evaluate(open.id, this.scripts.script(command));
    if (failure) return Fail(this.refused(failure));
    const parsed = shape.safeParse(answer);
    return parsed.success
      ? Ok(parsed.data)
      : Fail(
          new ToolRefusal(
            'The page did not answer as expected; it may still be loading. Try again.',
          ),
        );
  }

  /** Waits a little for the page to finish loading, then says where the tab is now. */
  private async settled(open: BrowserTab): Promise<string> {
    for (let attempt = 0; attempt < SETTLE_TRIES; attempt += 1) {
      const [ready] = await this.browsers.evaluate(open.id, this.scripts.script({ do: 'ready' }));
      if (ready === true) break;
      await this.sleep(POLL_MS);
    }
    const now = this.browsers.list(open.floorId).find((t) => t.id === open.id);
    return now ? `Now at ${this.where(now)}` : 'The tab has closed.';
  }

  private async pointed(open: BrowserTab, at: number): Promise<Result<Point, ToolRefusal>> {
    const [point, refusal] = await this.ask(open, { do: 'point', ref: at }, pointShape);
    if (refusal) return Fail(refusal);
    if (!point.found) {
      return Fail(
        new ToolRefusal(`There is no [ref=${at}] on the page now. Take a new web_snapshot.`),
      );
    }
    if (!point.visible)
      return Fail(new ToolRefusal(`${point.label} is not visible, so it cannot be used.`));
    return Ok(point);
  }

  private async inputs(
    open: BrowserTab,
    sent: readonly BrowserInput[],
  ): Promise<Result<void, ToolRefusal>> {
    for (const input of sent) {
      const [, failure] = await this.browsers.input(open.id, input);
      if (failure) return Fail(this.refused(failure));
    }
    return Ok(undefined);
  }
}
