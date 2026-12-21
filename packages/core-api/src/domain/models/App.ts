import type { AppCommand, AppGrants, AppRun } from '@cubo/contract/kernel/Apps';

export const APP_FILE = 'APP.md';
export const MAX_APP_TEXT = 50_000;
/** The largest page an app may have. */
export const MAX_APP_PAGE = 512 * 1024;
/**
 * An app on a floor, from a folder with an `APP.md` an agent made or the user had: a page with live state, commands that
 * run the project's own shell commands with no model, and its own lead (an agent type) for what needs judgment. What it
 * may do is what the user switched on. A global app is on every floor: it runs on the floor it is used on.
 */
export type App = AppManifest & {
  readonly id: string;
  /** The floor it was made on. */
  readonly floorId: string;
  /** On every floor, not only its own. */
  readonly global?: boolean;
  /** The folder it was installed from. */
  readonly folder: string;
  /** Its page as it was installed, when it has one. */
  readonly pageHtml?: string;
  readonly grants: AppGrants;
  /** What its last state command printed on its own floor. */
  readonly state?: string;
  /** What its last state command printed on each other floor, by floor id: a global app's. */
  readonly states?: Readonly<Record<string, string>>;
  /** When its state on its own floor was last printed. */
  readonly stateAt?: string;
  /** When its state on each other floor was last printed, by floor id. */
  readonly statesAt?: Readonly<Record<string, string>>;
  /** The floors whose wall it hangs on as a screen, by floor id: its own, or any floor when it is global. */
  readonly wallFloors?: readonly string[];
  readonly runs: readonly AppRun[];
  readonly installedAt: string;
  readonly updatedAt: string;
};

export type AppManifest = {
  /** Its name: lower-case letters, digits and hyphens, one per floor. */
  readonly name: string;
  readonly title: string;
  readonly description: string;
  /** Its page's file in the folder. */
  readonly page?: string;
  /** The agent type that leads it: what needs judgment goes to a person of that type. */
  readonly lead?: string;
  /**
   * The other agent types a command that starts its lead may hand work to, with a first `Lead: <type>` line: the user
   * sees them when they let the app hand work to its lead. Its own lead always may.
   */
  readonly leads?: readonly string[];
  /** What its lead reads before the work: the APP.md's text before the first command. */
  readonly instructions: string;
  readonly commands: readonly AppCommand[];
};
/** The folder, under the task's working folder, where an agent writes a new app for its floor. */
export const APPS_FOLDER = '.cubo/apps';

/** Where the person who makes an app writes it: in the project for its floor, or in the user's apps folder for all. */
export type AppPlace =
  { readonly global: false } | { readonly global: true; readonly folder: string };
/** The steps of how an app is written that read the same wherever it goes. */
export const APP_MANIFEST_STEP =
  '2. Its `APP.md` starts with frontmatter between two `---` lines: `name` (lower-case letters, digits and hyphens), ' +
  '`title`, `description` (what it is for, one sentence), `page` (its page file, e.g. `page.html`) and, when work ' +
  'needs judgment, `lead` (an agent type of the office) and, when its commands hand work to other types, `leads` ' +
  '(the other agent types they may hand work to, e.g. `leads: tester, software-engineer`). Then what its lead should ' +
  'know. Then a `## ` section per ' +
  "command: its title, a `Run:` line with a shell command, `State: yes` when what it prints is the app's live " +
  'state, and `Lead: yes` when what it prints is a request for its lead: when the command succeeds and prints ' +
  'something, and the user lets the app hand work to its lead, a task for its lead starts with what it printed. ' +
  'When its first printed line is `Lead: <agent type id>`, a person of that type leads instead (e.g. the type a ' +
  "card names) and the rest is the request; the type must be the app's own `lead` or one of its `leads`, or no " +
  'task starts, and that line never holds what the page gave as input.';
export const APP_PAGE_STEP =
  '3. Its page is one HTML file with everything inline: it runs sandboxed with no network. It gets the state with a ' +
  'message `{ type: "cubo:state", state, running, language, theme }`: `state` is all a state command printed, with no size ' +
  'limit, or `null` before one ran; `running` is an array of the names of the commands running now, empty when ' +
  'none is, so a button is busy while `running.includes("<command name>")`, never while `running` is truthy; ' +
  '`language` is the console\'s language, `"en"` or `"pt"`, and `theme` is `"light"` or `"dark"`: write the page ' +
  'in `language` and colour it for `theme`, never from `navigator.language`, which a sandboxed page cannot trust ' +
  "and which ignores the console's own switch. The message comes again when any of them changes and whenever a " +
  'run of the app ends, so redraw from each one. ' +
  'It runs a command with ' +
  '`parent.postMessage({ type: "cubo:run", command: "<command name>" }, "*")`, and may add `input`, a string of ' +
  'at most 200 characters (e.g. the id of the item clicked): the command reads it from the env var `CUBO_INPUT`, ' +
  'never from its own text, so its `Run:` line stays the same on every OS (e.g. the script reads ' +
  '`process.env.CUBO_INPUT`). Never put `CUBO_INPUT` on the `Run:` line (not as `$CUBO_INPUT` nor `%CUBO_INPUT%`): ' +
  "the install refuses it; read it inside the script. A command's name is its title in lower case with hyphens.";
export const APP_INSTALL_STEP =
  "4. Try each command in the floor's folder first, then call the office tool `apps_install` with the folder";
export const APP_INSTALL_CHECK =
  '. It tells you what is wrong, if anything; fix it and call it again. Calling it again later updates the app.';
export const APP_LIBRARY_STEP =
  'The user switches on what the app may do in Library › Apps, makes it global or copies it to other floors.';

/** How an app for the floor is written: what the built-in skill teaches. */
export const APP_HOW_TO: readonly string[] = [
  `1. Write it in a folder of its own: \`${APPS_FOLDER}/<name>/\` in your working folder, with your own tools.`,
  APP_MANIFEST_STEP,
  APP_PAGE_STEP,
  `${APP_INSTALL_STEP}${APP_INSTALL_CHECK}`,
  APP_LIBRARY_STEP,
];
