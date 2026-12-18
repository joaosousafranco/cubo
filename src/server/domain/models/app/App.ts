import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import {
  type AppCommand,
  type AppGrants,
  type AppRun,
  type AppStateMark,
  MAX_APP_COMMANDS,
  MAX_APP_RUNS,
  MAX_RUN_OUTPUT,
  MAX_STATE_LINE,
} from '#shared/kernel/Apps';

import { frontmatter } from '../library/Skill';
import { InvalidAppFailure } from './failures/InvalidAppFailure';

export const APP_FILE = 'APP.md';
export const MAX_APP_TEXT = 50_000;
/** The largest page an app may have. */
export const MAX_APP_PAGE = 512 * 1024;
const APP_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PAGE_FILE = /^[\w.-]+\.html?$/i;
const MAX_ID = 64;
const MAX_TITLE = 60;
const MAX_DESCRIPTION = 300;
const MAX_RUN = 500;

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
  /** What its lead reads before the work: the APP.md's text before the first command. */
  readonly instructions: string;
  readonly commands: readonly AppCommand[];
};

function invalid<T>(message: string): Result<T, InvalidAppFailure> {
  return Fail(new InvalidAppFailure(message));
}

/** A command's name from its title: "Refresh notes" is refresh-notes. */
const nameOf = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Reads a command's section: its title from the heading, then `Run:` and `State:` lines. */
function readCommand(heading: string, lines: readonly string[]): Result<AppCommand, InvalidAppFailure> {
  const title = heading.trim();
  const name = nameOf(title);
  if (!name || title.length > MAX_TITLE) return invalid(`A command's title has 1 to ${MAX_TITLE} characters.`);
  const fields = new Map<string, string>();
  for (const line of lines) {
    const field = /^(run|state):\s*(.*)$/i.exec(line.trim());
    if (field) fields.set(field[1]!.toLowerCase(), field[2]!.trim());
  }
  const run = fields.get('run') ?? '';
  if (!run || run.length > MAX_RUN) return invalid(`"${title}" needs a "Run:" line with its shell command.`);
  const state = (fields.get('state') ?? 'no').toLowerCase();
  if (state !== 'yes' && state !== 'no') return invalid(`"State:" of "${title}" is "yes" or "no".`);
  return Ok({ name, title, run, state: state === 'yes' });
}

/**
 * Reads an APP.md: frontmatter with its `name`, `title`, `description`, its `page` file and its `lead` (an agent type's
 * id), then what the lead should know, then a `## ` section per command with its `Run:` line and whether what it prints is
 * the app's state (`State: yes`).
 */
export function parseApp(text: string, agentTypeIds: readonly string[]): Result<AppManifest, InvalidAppFailure> {
  const source = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  if (source.length > MAX_APP_TEXT) return invalid(`An APP.md has at most ${MAX_APP_TEXT} characters.`);
  const lines = source.split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end < 0) {
    return invalid('An APP.md starts with frontmatter between two "---" lines, with its name, title and description.');
  }
  const fields = frontmatter(lines.slice(1, end));
  const name = fields.get('name') ?? '';
  if (!APP_ID.test(name) || name.length > MAX_ID) {
    return invalid(`An app's name is lower-case letters, digits and single hyphens, at most ${MAX_ID}.`);
  }
  const title = fields.get('title') || name;
  if (title.length > MAX_TITLE) return invalid(`An app's title has at most ${MAX_TITLE} characters.`);
  const description = fields.get('description') ?? '';
  if (!description || description.length > MAX_DESCRIPTION) {
    return invalid(`An app needs a description of what it is for, at most ${MAX_DESCRIPTION} characters.`);
  }
  const page = fields.get('page') || undefined;
  if (page !== undefined && !PAGE_FILE.test(page)) {
    return invalid('Its page is an .html file in the app’s folder, named without a folder.');
  }
  const lead = fields.get('lead') || undefined;
  if (lead !== undefined && !agentTypeIds.includes(lead)) {
    return invalid(`Its lead "${lead}" is not an agent type of the office.`);
  }
  const body = lines.slice(end + 1);
  const first = body.findIndex((line) => /^##\s+/.test(line));
  const sections: { heading: string; lines: string[] }[] = [];
  for (const line of first < 0 ? [] : body.slice(first)) {
    const heading = /^##\s+(.*)$/.exec(line);
    if (heading) sections.push({ heading: heading[1]!, lines: [] });
    else sections.at(-1)!.lines.push(line);
  }
  if (sections.length > MAX_APP_COMMANDS) return invalid(`An app has at most ${MAX_APP_COMMANDS} commands.`);
  const commands: AppCommand[] = [];
  for (const section of sections) {
    const [command, failure] = readCommand(section.heading, section.lines);
    if (failure) return Fail(failure);
    if (commands.some((each) => each.name === command.name)) {
      return invalid(`Two commands are called "${command.title}".`);
    }
    commands.push(command);
  }
  if (commands.length === 0 && !page) return invalid('An app has a page, a command or both.');
  const instructions = (first < 0 ? body : body.slice(0, first)).join('\n').trim();
  return Ok({
    name,
    title,
    description,
    ...(page ? { page } : {}),
    ...(lead ? { lead } : {}),
    instructions,
    commands,
  });
}

/** The grants an app keeps: only what it has, and only the commands it has. */
export function grantsFor(manifest: Pick<AppManifest, 'page' | 'lead' | 'commands'>, wanted: AppGrants): AppGrants {
  return {
    page: wanted.page && manifest.page !== undefined,
    lead: wanted.lead && manifest.lead !== undefined,
    tools: wanted.tools && manifest.commands.length > 0,
    automations: wanted.automations && manifest.commands.length > 0,
    commands: manifest.commands.map((command) => command.name).filter((name) => wanted.commands.includes(name)),
  };
}

/**
 * What an app an agent made may do at first: show its page, hand work to its lead and run each command when the user runs
 * it; not run through people's tools or automations until the user switches that on.
 */
export function madeGrants(manifest: Pick<AppManifest, 'page' | 'lead' | 'commands'>): AppGrants {
  return grantsFor(manifest, {
    page: true,
    lead: true,
    tools: false,
    automations: false,
    commands: manifest.commands.map((command) => command.name),
  });
}

/**
 * The grants an app keeps when it is installed again from its folder: a command whose shell command changed, and a new
 * one, start switched off.
 */
export function regrant(before: Pick<App, 'commands' | 'grants'>, after: AppManifest): AppGrants {
  const kept = after.commands.filter((command) =>
    before.commands.some(
      (old) => old.name === command.name && old.run === command.run && before.grants.commands.includes(old.name),
    ),
  );
  return grantsFor(after, { ...before.grants, commands: kept.map((command) => command.name) });
}

/** Whether the app is on the floor: its own floor, or any floor when it is global. */
export function availableOn(app: Pick<App, 'floorId' | 'global'>, floorId: string): boolean {
  return app.floorId === floorId || app.global === true;
}

/** What its last state command printed on the floor. */
export function stateOn(app: Pick<App, 'floorId' | 'state' | 'states'>, floorId: string): string | undefined {
  return floorId === app.floorId ? app.state : app.states?.[floorId];
}

/** What the office snapshot carries of a state instead of it: when it was printed, and its first line. */
function markOf(state: string, at: string): AppStateMark {
  return { at, line: state.split('\n', 1)[0]!.slice(0, MAX_STATE_LINE) };
}

/**
 * The app as the office snapshot shows it: without its page or its states, which can be of any size, but with a mark of
 * each state, so a browser knows when to read one again.
 */
export function appView(app: App, running: readonly string[]) {
  const { pageHtml: _page, state: _state, states: _states, stateAt: _stateAt, statesAt: _statesAt, ...rest } = app;
  // An app kept before the time of its state was recorded has its install time.
  const stateMark = app.state === undefined ? undefined : markOf(app.state, app.stateAt ?? app.installedAt);
  const stateMarks = Object.fromEntries(
    Object.entries(app.states ?? {}).map(([floorId, state]) => [
      floorId,
      markOf(state, app.statesAt?.[floorId] ?? app.installedAt),
    ]),
  );
  return {
    ...rest,
    ...(stateMark ? { stateMark } : {}),
    ...(Object.keys(stateMarks).length > 0 ? { stateMarks } : {}),
    running,
  };
}

/**
 * The app after a run on a floor: the run kept with the last ones, and what a state command printed as its state there.
 */
export function withRun(app: App, command: AppCommand, run: AppRun, printed: string | undefined, floorId: string): App {
  const runs = [...app.runs, { ...run, output: run.output.slice(-MAX_RUN_OUTPUT) }].slice(-MAX_APP_RUNS);
  if (!command.state || printed === undefined) return { ...app, runs, updatedAt: run.at };
  const changed =
    floorId === app.floorId
      ? { state: printed, stateAt: run.at }
      : { states: { ...app.states, [floorId]: printed }, statesAt: { ...app.statesAt, [floorId]: run.at } };
  return { ...app, ...changed, runs, updatedAt: run.at };
}

/** The app with the walls it hangs on: none is left out. */
function onWalls(app: App, wallFloors: readonly string[]): App {
  const { wallFloors: _wallFloors, ...rest } = app;
  return wallFloors.length > 0 ? { ...rest, wallFloors } : rest;
}

/** Whether the app hangs on the floor's wall: it is on the floor and the floor hung it. */
export function onWallOf(app: Pick<App, 'floorId' | 'global' | 'wallFloors'>, floorId: string): boolean {
  return availableOn(app, floorId) && (app.wallFloors ?? []).includes(floorId);
}

/** The app hung on the floor's wall as a screen, or taken down from it. */
export function withWall(app: App, floorId: string, onWall: boolean, now: string): App {
  const others = (app.wallFloors ?? []).filter((each) => each !== floorId);
  return { ...onWalls(app, onWall ? [...others, floorId] : others), updatedAt: now };
}

/**
 * The app made global, or only on its own floor again: then what it printed on the other floors goes, and so do the
 * other floors' walls.
 */
export function withGlobal(app: App, global: boolean, now: string): App {
  if (global) return { ...app, global: true, updatedAt: now };
  const { states: _states, statesAt: _statesAt, global: _global, ...rest } = app;
  const own = (app.wallFloors ?? []).filter((each) => each === app.floorId);
  return { ...onWalls(rest, own), updatedAt: now };
}

/** A copy of the app on another floor: what it is and what it may do, without its runs, its state or a wall. */
export function copyOf(app: App, id: string, floorId: string, now: string): App {
  const {
    global: _global,
    state: _state,
    states: _states,
    stateAt: _stateAt,
    statesAt: _statesAt,
    wallFloors: _wallFloors,
    ...rest
  } = app;
  return { ...rest, id, floorId, runs: [], installedAt: now, updatedAt: now };
}

/** What the app's lead reads before the user's request: the app, what it knows, its commands and its state now. */
export function leadBrief(app: App, request: string, floorId = app.floorId): string {
  const state = stateOn(app, floorId);
  const commands = app.commands
    .filter((command) => app.grants.commands.includes(command.name))
    .map((command) => `- ${command.title}: \`${command.run}\``);
  return [
    `[App: ${app.title}] You lead the app “${app.title}” on this floor: ${app.description}`,
    ...(app.instructions ? [app.instructions] : []),
    ...(commands.length > 0 ? [`Its commands, which the user lets run:\n${commands.join('\n')}`] : []),
    ...(state ? [`Its state now:\n${state.slice(0, 4000)}`] : []),
    `The user asks:\n${request}`,
  ].join('\n\n');
}

/** The folder, under the task's working folder, where an agent writes a new app for its floor. */
export const APPS_FOLDER = '.cubo/apps';

/** Where the person who makes an app writes it: in the project for its floor, or in the user's apps folder for all. */
export type AppPlace = { readonly global: false } | { readonly global: true; readonly folder: string };

/** How an app is written and how it comes onto the floor, written where the place says. */
export function appHowTo(place: AppPlace): readonly string[] {
  return [
    place.global
      ? `1. Write it in a folder of its own, named after it, in the user's apps folder \`${place.folder}\`, with your own ` +
        'tools: it is on every floor, so it is not part of this project.'
      : `1. Write it in a folder of its own: \`${APPS_FOLDER}/<name>/\` in your working folder, with your own tools.`,
    '2. Its `APP.md` starts with frontmatter between two `---` lines: `name` (lower-case letters, digits and hyphens), ' +
      '`title`, `description` (what it is for, one sentence), `page` (its page file, e.g. `page.html`) and, when work ' +
      'needs judgment, `lead` (an agent type of the office). Then what its lead should know. Then a `## ` section per ' +
      "command: its title, a `Run:` line with a shell command, and `State: yes` when what it prints is the app's live " +
      'state.' +
      (place.global
        ? ' Its commands run in the folder of the floor it is used on: keep them to what every project has.'
        : ''),
    '3. Its page is one HTML file with everything inline: it runs sandboxed with no network. It gets the state with a ' +
      'message `{ type: "cubo:state", state, running }`: `state` is all a state command printed, with no size ' +
      'limit, or `null` before one ran; `running` is an array of the names of the commands running now, empty when ' +
      'none is, so a button is busy while `running.includes("<command name>")`, never while `running` is truthy. ' +
      'It runs a command with ' +
      '`parent.postMessage({ type: "cubo:run", command: "<command name>" }, "*")`. A command\'s name is its title ' +
      'in lower case with hyphens.',
    "4. Try each command in the floor's folder first, then call the office tool `apps_install` with the folder" +
      (place.global ? ' and `global: true`' : '') +
      '. It tells you what is wrong, if anything; fix it and call it again. Calling it again later updates the app.',
    'The user switches on what the app may do in Library › Apps, makes it global or copies it to other floors.',
  ];
}

/** How an app for the floor is written: what the built-in skill teaches. */
export const APP_HOW_TO: readonly string[] = appHowTo({ global: false });

/**
 * What the person who makes an app reads: the user's description, how an app is written, where, and how it comes onto
 * the floor, or onto every floor.
 */
export function buildBrief(request: string, place: AppPlace = { global: false }): string {
  return [
    `[New app] Make an app for ${place.global ? 'every floor' : 'this floor'}, as the user describes it:\n\n${request}`,
    ['How to make it:', ...appHowTo(place), 'Say in a few sentences what you made.'].join('\n'),
  ].join('\n\n');
}
