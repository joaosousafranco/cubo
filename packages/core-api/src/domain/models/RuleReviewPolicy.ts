import type { ActionKind, AutonomyLevel } from '@cubo/contract/kernel/Autonomy';
import type { ModelTier } from '@cubo/contract/kernel/Models';

/*
 * Every choice about how the rule reviewer checks a request, in one place. These are constants, not settings: nothing an
 * agent can reach changes them. Two choices need no constant: a harness that runs actions without asking is not
 * changed, the office only says that rules cannot see those; and a rule that looks too broad is warned about, not
 * refused, when it is saved.
 */

/** How long the reviewer has, from the question to its answer. */
export const REVIEW_TIMEOUT_MS = 30_000;
/**
 * The office's own web tools that act on a page: their requests go to the person as not checked. Temporary, until what a
 * page is read by can be trusted; take this list and its one use in `UncheckedRequests` out then.
 */
export const UNCHECKED_WEB_TOOLS: readonly string[] = [
  'web_click',
  'web_type',
  'web_press',
  'web_select',
  'web_eval',
];
/** The office's web tools that go to an address, with the keys of their input that may hold it. */
export const WEB_ADDRESS_KEYS: Readonly<Record<string, readonly string[]>> = {
  web_open: ['address', 'url'],
  web_go: ['to', 'url'],
};
/** What `web_go` takes in place of an address: each runs the page again, and whatever it was sent. */
export const PAGE_STEPS: readonly string[] = ['back', 'forward', 'reload'];
/** Names that servers and tools that drive a browser, or the whole screen, go by. */
const BROWSERS =
  'playwright|puppeteer|selenium|webdriver|chrome|stagehand|devtools|firefox|safari|computer[-_]?use';
/** A server, or a tool, named like one that drives a browser: all of it is held, as the office knows none of them. */
export const BROWSER_SERVER = new RegExp(`browser|${BROWSERS}|(?:^|[_.:/-])cdp(?![a-z])`, 'i');
export const BROWSER_TOOL = new RegExp(`(?:^|[_.:/-])(?:browser|cdp|${BROWSERS})[_-]`, 'i');
/** An address that only shows a page. Any other, `javascript:` among them, can act on the one that is open. */
export const PAGE_ADDRESS = /^(https?:|about:blank$)/i;
/** Harnesses that send too little of what they ask (a title or names alone) for it to be judged. */
export const UNJUDGED_HARNESS_IDS: readonly string[] = ['gemini-cli'];
/** A full text nested deeper than this, or holding more values than the next, is never judged. */
export const MAX_REVIEW_NESTING = 64;
export const MAX_REVIEW_VALUES = 10_000;
/** How often a check is made again because what it was about changed meanwhile, before the person is asked. */
export const MAX_REVIEW_LOOKS_AGAIN = 2;
/** The tier of the office's harness the reviewer runs on. */
export const REVIEW_TIER: ModelTier = 'standard';
/** Rows never reviewed: reading changes nothing. */
export const UNREVIEWED_ROWS: readonly ActionKind[] = ['read'];
/**
 * Checks a task has before every further request just asks: a task that repeats has as many for each of its runs, so it
 * has no total.
 */
export const TASK_REVIEW_BUDGET = 200;
/** How many checks of one task and its sub-tasks are asked at once; the rest wait their turn. */
export const MAX_CHECKS_AT_ONCE = 3;
/** Keys of a tool's input that only describe the call: they do not say what it does. */
export const DESCRIPTION_KEYS: readonly string[] = ['description', 'command_description'];
/** Keys of a tool's input that say where it runs: they do not say what it does. */
export const PLACE_KEYS: readonly string[] = ['cwd'];
/** Keys of a tool's input that say what else it may reach: they do not say what it does. */
export const REACH_KEYS: readonly string[] = ['additionalPermissions'];
/** Keys of a tool's input that name the server a tool is on: they do not say what it does. */
export const SERVER_KEYS: readonly string[] = ['serverName'];
/** A number under one of these says how long to wait: it does not say what the call does. */
export const TIMEOUT_KEYS: readonly string[] = ['timeout', 'timeoutMs', 'timeout_ms'];
/** Under one of these, the shape of a form says what may be answered, not what runs. */
export const FORM_KEYS: readonly string[] = ['schema'];
/** Keys of a tool's input that name a file: on their own they do not say what an edit changes. */
export const PATH_KEYS: readonly string[] = [
  'path',
  'paths',
  'file',
  'filename',
  'file_path',
  'filePath',
  'abs_path',
  'absolute_path',
  'notebook_path',
];
/**
 * Keys of a tool's input that say where a move sends a file. Apart from `PATH_KEYS`, which also say whether an edit
 * shows what it changes.
 */
export const DESTINATION_KEYS: readonly string[] = [
  'new_path',
  'newPath',
  'new_file_path',
  'newFilePath',
  'destination',
  'destination_path',
  'destinationPath',
  'target_path',
  'targetPath',
  'move_path',
  'movePath',
  'dest',
  'dst',
];
/** As `DESTINATION_KEYS`, for a move alone: in another edit these may hold its text. */
export const MOVE_DESTINATION_KEYS: readonly string[] = ['to', 'target'];
/** Keys of a tool's input that hold the command of a request that runs one. */
export const COMMAND_KEYS: readonly string[] = ['command', 'cmd', 'script', 'code'];
/** The fields a command's arguments may be sent under, apart from the command itself. */
export const ARGUMENT_KEYS: readonly string[] = [
  'args',
  'arguments',
  'argv',
  'flags',
  'options',
  'subcommand',
];
/**
 * Variables of a program whose value no rule is likely to be about: keeping one from the model does not send the request
 * to the person.
 */
export const HARMLESS_VARIABLES: readonly string[] = [
  'CI',
  'COLUMNS',
  'FORCE_COLOR',
  'LANG',
  'LC_ALL',
  'LINES',
  'NO_COLOR',
  'TERM',
  'TZ',
];
/**
 * Variables whose plain value is sent as it is: it says how a program runs, which a rule may well be about, and is no
 * secret.
 */
export const SHOWN_VARIABLES: readonly string[] = ['NODE_ENV', 'PORT'];
/** The same request of a task, under the same rules, is decided as it was. */
export const REUSE_DECISIONS = true;
/**
 * How far a rule that allows may loosen the dial, per row, once there are such rules: a row that asks goes ahead and is
 * told, and deleting and shaping the office still ask.
 */
export const ALLOW_CEILING: Readonly<Record<ActionKind, AutonomyLevel | 'none'>> = {
  read: 'tell',
  edit: 'tell',
  run: 'tell',
  network: 'tell',
  commit: 'tell',
  pullRequest: 'tell',
  outside: 'tell',
  delete: 'none',
  schedule: 'tell',
  shape: 'none',
};
/** The reviewer is the office itself, not a person on a floor; the console translates this name. */
export const REVIEWER_NAME = 'Rule reviewer';

/**
 * The longest request the reviewer is sent, in characters of its full text; a longer one is not judged in part, the
 * person is asked. About 15,000 to 20,000 tokens: it holds a new file of some 600 lines, which a harness sends twice (as
 * the tool's input and as a diff), answers within the time a check has, and bounds what one check costs.
 */
export const MAX_REVIEW_INPUT = 60_000;
/** The most of the reviewer's reason that is kept. */
export const MAX_REVIEW_REASON = 300;
/** A longer reply is not read. */
export const MAX_REVIEW_REPLY = 20_000;
/** A reason holding this many characters in a row from the action is not kept: it may be quoting a secret. */
export const ECHO_RUN = 16;
