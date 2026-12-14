import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import type { BrowserInput, BrowserTab } from '../../domain/models/browser/Browser';
import { BrowserFailure } from '../../domain/models/browser/failures/BrowserFailure';
import type { BrowserTabNotFoundFailure } from '../../domain/models/browser/failures/BrowserTabNotFoundFailure';
import type { FloorBrowsers } from '../../domain/services/browsers/FloorBrowsers';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';
import { type PageCommand, pageScript } from './PageScripts';
import type { TerminalAccess, TerminalSeat } from './TerminalTools';
import { BACKSPACE_KEY, ENTER_KEY, keyStrokes } from './WebKeys';

type Browsers = Pick<
  FloorBrowsers,
  | 'list'
  | 'numbered'
  | 'start'
  | 'navigate'
  | 'back'
  | 'forward'
  | 'reload'
  | 'input'
  | 'evaluate'
  | 'screenshot'
  | 'close'
>;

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
const ref = z.number().int().min(1).describe('The element’s number, [ref=N], from web_snapshot or web_find.');

const pageShape = z.object({ title: z.string(), url: z.string() });
const textShape = pageShape.extend({ text: z.string() });
const foundShape = pageShape.extend({ lines: z.array(z.string()) });
const pointShape = z.union([
  z.object({ found: z.literal(false) }),
  z.object({ found: z.literal(true), label: z.string(), x: z.number(), y: z.number(), visible: z.boolean() }),
]);
const focusShape = z.object({ found: z.boolean(), editable: z.boolean() });
const selectShape = z.object({ found: z.boolean(), chosen: z.array(z.string()), missing: z.array(z.string()) });

type Point = { readonly label: string; readonly x: number; readonly y: number };

const sleepFor = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function where(open: BrowserTab): string {
  return `tab ${open.number}: ${open.title} — ${open.url}`;
}

/** One line per tab, as web_tabs answers; the caller's own last tab is marked. */
export function describeBrowserTabs(tabs: readonly BrowserTab[], mine: string | undefined): string {
  if (tabs.length === 0) return 'No browser tabs are open on this floor. Open one with web_open.';
  const lines = tabs.map((t) => {
    const who = t.openedBy.kind === 'you' ? 'the user' : t.openedBy.name;
    return `${t.number}. ${t.title} — ${t.url}, opened by ${who}${t.id === mine ? ' (your current tab)' : ''}`;
  });
  return `Browser tabs on this floor:\n${lines.join('\n')}`;
}

function shown(value: unknown): string {
  const text = value === undefined ? 'undefined' : JSON.stringify(value, null, 2);
  return text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}\n[… cut at ${TEXT_LIMIT} characters]` : text;
}

function clicks({ x, y }: Point, count: number): BrowserInput[] {
  const sent: BrowserInput[] = [
    { kind: 'mouse', type: 'mouseMoved', x, y, button: 'none', clickCount: 0, modifiers: 0 },
  ];
  for (let clickCount = 1; clickCount <= count; clickCount += 1) {
    sent.push({ kind: 'mouse', type: 'mousePressed', x, y, button: 'left', clickCount, modifiers: 0 });
    sent.push({ kind: 'mouse', type: 'mouseReleased', x, y, button: 'left', clickCount, modifiers: 0 });
  }
  return sent;
}

/**
 * The floor browser for agents, Playwright-like: the same tabs the user watches live in the dock. Reading a page,
 * its snapshot, finding on it, waiting and screenshots change nothing and need no approval; opening, going, clicking,
 * typing, pressing, choosing, running scripts and closing ask the user first, unless the task's run mode allows it.
 */
export function webTools(browsers: Browsers, access: TerminalAccess, sleep = sleepFor): OfficeTool[] {
  const current = new Map<string, string>();

  const seated = async (taskId: string): Promise<Result<TerminalSeat, ToolRefusal>> => {
    const seat = await access.seat(taskId);
    return seat ? Ok(seat) : Fail(new ToolRefusal('This task has no floor browser.'));
  };

  const found = async (taskId: string, number: number | undefined): Promise<Result<BrowserTab, ToolRefusal>> => {
    const [seat, refusal] = await seated(taskId);
    if (refusal) return Fail(refusal);
    const tabs = browsers.list(seat.floorId);
    const open =
      number === undefined
        ? (tabs.find((t) => t.id === current.get(taskId)) ?? tabs.at(-1))
        : browsers.numbered(seat.floorId, number);
    if (!open) {
      return Fail(
        new ToolRefusal(
          number === undefined
            ? 'No browser tab is open on this floor. Open one with web_open.'
            : `There is no browser tab ${number}. See web_tabs.`,
        ),
      );
    }
    current.set(taskId, open.id);
    return Ok(open);
  };

  const allowed = async (taskId: string, title: string, detail: string): Promise<Result<void, ToolRefusal>> =>
    (await access.approve(taskId, title, detail))
      ? Ok(undefined)
      : Fail(new ToolRefusal('The user did not allow it. Do not try again unless they ask.'));

  const refused = (failure: BrowserFailure | BrowserTabNotFoundFailure) =>
    new ToolRefusal(
      failure instanceof BrowserFailure
        ? `The browser could not do it: ${failure.message}`
        : 'That tab was closed meanwhile. See web_tabs.',
    );

  const ask = async <S extends z.ZodType>(
    open: BrowserTab,
    command: PageCommand,
    shape: S,
  ): Promise<Result<z.output<S>, ToolRefusal>> => {
    const [answer, failure] = await browsers.evaluate(open.id, pageScript(command));
    if (failure) return Fail(refused(failure));
    const parsed = shape.safeParse(answer);
    return parsed.success
      ? Ok(parsed.data)
      : Fail(new ToolRefusal('The page did not answer as expected; it may still be loading. Try again.'));
  };

  /** Waits a little for the page to finish loading, then says where the tab is now. */
  const settled = async (open: BrowserTab): Promise<string> => {
    for (let attempt = 0; attempt < SETTLE_TRIES; attempt += 1) {
      const [ready] = await browsers.evaluate(open.id, pageScript({ do: 'ready' }));
      if (ready === true) break;
      await sleep(POLL_MS);
    }
    const now = browsers.list(open.floorId).find((t) => t.id === open.id);
    return now ? `Now at ${where(now)}` : 'The tab has closed.';
  };

  const pointed = async (open: BrowserTab, at: number): Promise<Result<Point, ToolRefusal>> => {
    const [point, refusal] = await ask(open, { do: 'point', ref: at }, pointShape);
    if (refusal) return Fail(refusal);
    if (!point.found) {
      return Fail(new ToolRefusal(`There is no [ref=${at}] on the page now. Take a new web_snapshot.`));
    }
    if (!point.visible) return Fail(new ToolRefusal(`${point.label} is not visible, so it cannot be used.`));
    return Ok(point);
  };

  const inputs = async (open: BrowserTab, sent: readonly BrowserInput[]): Promise<Result<void, ToolRefusal>> => {
    for (const input of sent) {
      const [, failure] = await browsers.input(open.id, input);
      if (failure) return Fail(refused(failure));
    }
    return Ok(undefined);
  };

  return [
    defineTool({
      name: 'web_tabs',
      description:
        'The floor browser’s tabs: number, title, address, who opened it. The user watches these tabs live in the side ' +
        'pane, each tagged with the name of whoever opened it, and sign-ins last between tasks.',
      input: z.object({}),
      run: async ({ taskId }) => {
        const [seat, refusal] = await seated(taskId);
        return refusal ? Fail(refusal) : Ok(describeBrowserTabs(browsers.list(seat.floorId), current.get(taskId)));
      },
    }),
    defineTool({
      name: 'web_open',
      description:
        'Opens a new tab on the floor browser, at `url` or a blank page, and makes it your current tab. The user watches ' +
        'it live in the side pane, tagged with your name. Open as many tabs as the work needs. An address without a ' +
        'scheme gets https (http for localhost); words that are not an address are searched for.',
      input: z.object({ url: z.string().max(4000).optional().describe('Where to go.') }),
      run: async ({ taskId }, { url }) => {
        const [seat, refusal] = await seated(taskId);
        if (refusal) return Fail(refusal);
        const [, denied] = await allowed(taskId, 'Open a browser tab', url || 'A blank page');
        if (denied) return Fail(denied);
        const [opened, failure] = await browsers.start(
          seat.floorId,
          { kind: 'agent', taskId, name: seat.name },
          url ?? '',
        );
        if (failure) {
          const why = failure instanceof BrowserFailure ? failure.message : 'the floor is gone';
          return Fail(new ToolRefusal(`The floor browser could not open a tab: ${why}`));
        }
        current.set(taskId, opened.id);
        return Ok(`Opened tab ${opened.number}. ${await settled(opened)}`);
      },
    }),
    defineTool({
      name: 'web_go',
      description: 'Goes to `url` in a tab, or "back", "forward" or "reload", and waits for the page to load.',
      input: z.object({ url: z.string().min(1).max(4000).describe('An address, or back, forward or reload.'), tab }),
      run: async ({ taskId }, { url, tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [, denied] = await allowed(taskId, `Go to an address in browser tab ${open.number}`, url);
        if (denied) return Fail(denied);
        const step = url.trim().toLowerCase();
        const [, failure] =
          step === 'back'
            ? await browsers.back(open.id)
            : step === 'forward'
              ? await browsers.forward(open.id)
              : step === 'reload'
                ? await browsers.reload(open.id)
                : await browsers.navigate(open.id, url);
        return failure ? Fail(refused(failure)) : Ok(await settled(open));
      },
    }),
    defineTool({
      name: 'web_read',
      description: 'A tab’s page as plain text, as a reader sees it: the quickest way to learn what a page says.',
      input: z.object({ tab }),
      run: async ({ taskId }, { tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [page, failure] = await ask(open, { do: 'read', limit: TEXT_LIMIT }, textShape);
        return failure
          ? Fail(failure)
          : Ok(`# ${page.title}\n${page.url}\n\n${page.text || '(the page shows no text)'}`);
      },
    }),
    defineTool({
      name: 'web_snapshot',
      description:
        'A tab’s page as an outline: text, headings, and every link, button and field with a number, [ref=N], to use ' +
        'with web_click, web_type, web_select and web_hover. Numbers change with each snapshot; take a new one after ' +
        'the page changes.',
      input: z.object({ tab }),
      run: async ({ taskId }, { tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [page, failure] = await ask(open, { do: 'snapshot', limit: TEXT_LIMIT }, textShape);
        return failure ? Fail(failure) : Ok(`# ${page.title}\n${page.url}\n\n${page.text || '(the page is empty)'}`);
      },
    }),
    defineTool({
      name: 'web_find',
      description:
        'Finds elements whose text, label or value has `text` (any case), each with its [ref=N]; quicker than a ' +
        'whole snapshot on a long page.',
      input: z.object({ text: z.string().min(1).max(500).describe('What to look for.'), tab }),
      run: async ({ taskId }, { text, tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [page, failure] = await ask(open, { do: 'find', text, limit: FIND_LIMIT }, foundShape);
        if (failure) return Fail(failure);
        return Ok(page.lines.length > 0 ? page.lines.join('\n') : `Nothing on ${page.url} has "${text}".`);
      },
    }),
    defineTool({
      name: 'web_click',
      description: 'Clicks an element by its [ref=N] (twice with `double`), then waits for the page to settle.',
      input: z.object({ ref, double: z.boolean().optional().describe('A double click.'), tab }),
      run: async ({ taskId }, { ref: at, double, tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [point, missing] = await pointed(open, at);
        if (missing) return Fail(missing);
        const [, denied] = await allowed(taskId, `Click in browser tab ${open.number}`, point.label);
        if (denied) return Fail(denied);
        const [, failure] = await inputs(open, clicks(point, double ? 2 : 1));
        return failure ? Fail(failure) : Ok(`Clicked ${point.label}. ${await settled(open)}`);
      },
    }),
    defineTool({
      name: 'web_hover',
      description: 'Moves the pointer over an element by its [ref=N]: to open a menu or show a tooltip.',
      input: z.object({ ref, tab }),
      run: async ({ taskId }, { ref: at, tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [point, missing] = await pointed(open, at);
        if (missing) return Fail(missing);
        const [, failure] = await inputs(open, clicks(point, 0));
        return failure ? Fail(failure) : Ok(`The pointer is over ${point.label}.`);
      },
    }),
    defineTool({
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
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [point, missing] = await pointed(open, at);
        if (missing) return Fail(missing);
        const [, denied] = await allowed(taskId, `Type in browser tab ${open.number}`, `${point.label}: ${text}`);
        if (denied) return Fail(denied);
        const [focus, unfocused] = await ask(open, { do: 'focus', ref: at, clear: !append }, focusShape);
        if (unfocused) return Fail(unfocused);
        if (!focus.found || !focus.editable) return Fail(new ToolRefusal(`${point.label} is not a field to type in.`));
        const typing: BrowserInput[] = text ? [{ kind: 'text', text }] : BACKSPACE_KEY;
        const [, failure] = await inputs(open, [...typing, ...(submit ? ENTER_KEY : [])]);
        if (failure) return Fail(failure);
        return Ok(
          submit ? `Typed into ${point.label} and pressed Enter. ${await settled(open)}` : `Typed into ${point.label}.`,
        );
      },
    }),
    defineTool({
      name: 'web_press',
      description:
        'Presses a key on the page where its focus is: Enter, Tab, Escape, Backspace, Delete, ArrowUp, ArrowDown, ' +
        'ArrowLeft, ArrowRight, Home, End, PageUp, PageDown, Space, F1–F12 or one character, with modifiers such as ' +
        'Control+a or Shift+Tab.',
      input: z.object({ key: z.string().min(1).max(40).describe('The key or combination.'), tab }),
      run: async ({ taskId }, { key, tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const strokes = keyStrokes(key);
        if (!strokes) return Fail(new ToolRefusal(`"${key}" is not a key web_press knows.`));
        const [, denied] = await allowed(taskId, `Press a key in browser tab ${open.number}`, key);
        if (denied) return Fail(denied);
        const [, failure] = await inputs(open, strokes);
        return failure ? Fail(failure) : Ok(`Pressed ${key}. ${await settled(open)}`);
      },
    }),
    defineTool({
      name: 'web_select',
      description: 'Chooses options, by value or by the text shown, in a drop-down by its [ref=N].',
      input: z.object({
        ref,
        values: z.array(z.string().max(1000)).min(1).max(50).describe('The options to choose.'),
        tab,
      }),
      run: async ({ taskId }, { ref: at, values, tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [point, missing] = await pointed(open, at);
        if (missing) return Fail(missing);
        const [, denied] = await allowed(
          taskId,
          `Choose in browser tab ${open.number}`,
          `${point.label}: ${values.join(', ')}`,
        );
        if (denied) return Fail(denied);
        const [chosen, failure] = await ask(open, { do: 'select', ref: at, values }, selectShape);
        if (failure) return Fail(failure);
        if (chosen.chosen.length === 0 && chosen.missing.length === values.length) {
          return Fail(new ToolRefusal(`${point.label} has none of those options, or is not a drop-down.`));
        }
        const left = chosen.missing.length > 0 ? ` Not found: ${chosen.missing.join(', ')}.` : '';
        return Ok(`Chosen in ${point.label}: ${chosen.chosen.join(', ')}.${left}`);
      },
    }),
    defineTool({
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
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const tries = Math.ceil((seconds * 1000) / POLL_MS);
        for (let attempt = 0; attempt < tries; attempt += 1) {
          if (attempt > 0) await sleep(POLL_MS);
          const [there, failure] = await ask(open, { do: 'contains', text: wanted }, z.boolean());
          if (failure) return Fail(failure);
          if (there === (text !== undefined)) {
            return Ok(text !== undefined ? `"${text}" is on the page.` : `"${wanted}" is gone from the page.`);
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
    defineTool({
      name: 'web_eval',
      description:
        'Runs a JavaScript expression in the page and answers its value as JSON; a promise is awaited. For what the ' +
        'other tools cannot do.',
      input: z.object({ expression: z.string().min(1).max(20000).describe('The expression to run.'), tab }),
      run: async ({ taskId }, { expression, tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [, denied] = await allowed(taskId, `Run a script in browser tab ${open.number}`, expression);
        if (denied) return Fail(denied);
        const [value, failure] = await browsers.evaluate(open.id, expression);
        return failure ? Fail(refused(failure)) : Ok(shown(value));
      },
    }),
    defineTool({
      name: 'web_screenshot',
      description: 'A picture of what a tab shows now.',
      input: z.object({ tab }),
      run: async ({ taskId }, { tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [image, failure] = await browsers.screenshot(open.id);
        return failure ? Fail(refused(failure)) : Ok({ text: `A picture of ${where(open)}`, image });
      },
    }),
    defineTool({
      name: 'web_close',
      description: 'Closes a tab. Never close a tab the user opened unless they asked.',
      input: z.object({ tab }),
      run: async ({ taskId }, { tab: number }) => {
        const [open, refusal] = await found(taskId, number);
        if (refusal) return Fail(refusal);
        const [, denied] = await allowed(taskId, `Close browser tab ${open.number}`, `${open.title} — ${open.url}`);
        if (denied) return Fail(denied);
        current.delete(taskId);
        const [, failure] = await browsers.close(open.id);
        return failure ? Fail(refused(failure)) : Ok(`Closed tab ${open.number}.`);
      },
    }),
  ];
}
