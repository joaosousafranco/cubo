// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppInput } from '@cubo/contract/kernel/AppInput';
import {
  APP_INPUT_VARIABLE,
  type AppCommand,
  type AppGrants,
  type AppRun,
  type AppRunNote,
  type AppStateMark,
  MAX_APP_COMMANDS,
  MAX_APP_INPUT,
  MAX_APP_RUNS,
  MAX_RUN_OUTPUT,
  MAX_STATE_LINE,
} from '@cubo/contract/kernel/Apps';
import { MISLEADING_IN_NAMES } from '@cubo/contract/kernel/PlainTexts';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import {
  APP_HOW_TO,
  APP_INSTALL_CHECK,
  APP_INSTALL_STEP,
  APP_LIBRARY_STEP,
  APP_MANIFEST_STEP,
  APP_PAGE_STEP,
  type App,
  type AppManifest,
  type AppPlace,
  MAX_APP_TEXT,
} from './App';
import { InvalidAppFailure } from './InvalidAppFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from './SkillFiles';

const APP_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const PAGE_FILE = /^[\w.-]+\.html?$/i;

const MAX_ID = 64;

const MAX_TITLE = 60;

const MAX_DESCRIPTION = 300;

const MAX_RUN = 500;

/** Reads an app's APP.md, keeps its grants, runs and wall places, and writes the briefs its lead and makers read. */
@Injectable()
export class AppRules {
  constructor(
    private readonly skillFiles: SkillFiles,
    private readonly appInput: AppInput,
    private readonly written: WrittenOutTexts,
  ) {}

  /** Why a page's input may not reach a command, in words, or nothing when it may. */
  inputProblem(input: string | undefined): string | undefined {
    if (input === undefined) return undefined;
    const problem = this.appInput.problem(input);
    if (problem === 'tooLong') return `A command’s input has at most ${MAX_APP_INPUT} characters.`;
    return problem === 'control' ? 'A command’s input has no control characters.' : undefined;
  }

  private invalid<T>(message: string): Result<T, InvalidAppFailure> {
    return Fail(new InvalidAppFailure(message));
  }

  private misleading<T>(what: string): Result<T, InvalidAppFailure> {
    return this.invalid(
      `${what} may not hold control characters, line breaks or text-direction characters.`,
    );
  }

  /** A command's name from its title: "Refresh notes" is refresh-notes. */
  private nameOf(title: string) {
    return title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  /** Reads a command's section: its title from the heading, then `Run:`, `State:` and `Lead:` lines. */
  private readCommand(
    heading: string,
    lines: readonly string[],
  ): Result<AppCommand, InvalidAppFailure> {
    const title = heading.trim();
    const name = this.nameOf(title);
    if (!name || title.length > MAX_TITLE)
      return this.invalid(`A command's title has 1 to ${MAX_TITLE} characters.`);
    if (MISLEADING_IN_NAMES.test(title)) return this.misleading('A command’s title');
    const fields = new Map<string, string>();
    for (const line of lines) {
      const field = /^(run|state|lead):\s*(.*)$/is.exec(line.trim());
      if (field) fields.set(field[1]!.toLowerCase(), field[2]!.trim());
    }
    const run = fields.get('run') ?? '';
    if (!run || run.length > MAX_RUN)
      return this.invalid(`"${title}" needs a "Run:" line with its shell command.`);
    if (MISLEADING_IN_NAMES.test(run)) return this.misleading(`The "Run:" line of "${title}"`);
    if (run.toUpperCase().includes(APP_INPUT_VARIABLE)) {
      return this.invalid(
        `"${title}" names ${APP_INPUT_VARIABLE} on its "Run:" line: read ${APP_INPUT_VARIABLE} inside the script, so ` +
          'the shell never reads the input.',
      );
    }
    const state = (fields.get('state') ?? 'no').toLowerCase();
    if (state !== 'yes' && state !== 'no')
      return this.invalid(`"State:" of "${title}" is "yes" or "no".`);
    const lead = (fields.get('lead') ?? 'no').toLowerCase();
    if (lead !== 'yes' && lead !== 'no')
      return this.invalid(`"Lead:" of "${title}" is "yes" or "no".`);
    return Ok({
      name,
      title,
      run,
      state: state === 'yes',
      ...(lead === 'yes' ? { lead: true } : {}),
    });
  }

  /**
   * Reads the `leads` field: agent type ids, apart by commas or spaces, in brackets or not, each once and each one of the
   * office's. An app that lists them has its own lead.
   */
  private readLeads(
    value: string,
    lead: string | undefined,
    agentTypeIds: readonly string[],
  ): Result<readonly string[], InvalidAppFailure> {
    const leads = [
      ...new Set(
        value
          .replace(/^\[|\]$/g, '')
          .split(/[\s,]+/)
          .filter(Boolean),
      ),
    ];
    if (leads.length > 0 && lead === undefined)
      return this.invalid('An app with "leads" needs its own "lead".');
    const unknown = leads.find((each) => !agentTypeIds.includes(each));
    if (unknown !== undefined)
      return this.invalid(`"${unknown}" in its leads is not an agent type of the office.`);
    return Ok(leads);
  }

  /**
   * Reads an APP.md: frontmatter with its `name`, `title`, `description`, its `page` file and its `lead` (an agent type's
   * id) and `leads` (the other agent types its commands may hand work to), then what the lead should know, then a `## ` section per command with its `Run:` line, whether what it prints is
   * the app's state (`State: yes`) and whether it is a request that starts the app's lead (`Lead: yes`).
   */
  parseApp(text: string, agentTypeIds: readonly string[]): Result<AppManifest, InvalidAppFailure> {
    const source = text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
    if (source.length > MAX_APP_TEXT)
      return this.invalid(`An APP.md has at most ${MAX_APP_TEXT} characters.`);
    const lines = source.split('\n');
    const end = lines.indexOf('---', 1);
    if (lines[0] !== '---' || end < 0) {
      return this.invalid(
        'An APP.md starts with frontmatter between two "---" lines, with its name, title and description.',
      );
    }
    const fields = this.skillFiles.frontmatter(lines.slice(1, end));
    const name = fields.get('name') ?? '';
    if (!APP_ID.test(name) || name.length > MAX_ID) {
      return this.invalid(
        `An app's name is lower-case letters, digits and single hyphens, at most ${MAX_ID}.`,
      );
    }
    const title = fields.get('title') || name;
    if (title.length > MAX_TITLE)
      return this.invalid(`An app's title has at most ${MAX_TITLE} characters.`);
    if (MISLEADING_IN_NAMES.test(title)) return this.misleading('An app’s title');
    const description = fields.get('description') ?? '';
    if (!description || description.length > MAX_DESCRIPTION) {
      return this.invalid(
        `An app needs a description of what it is for, at most ${MAX_DESCRIPTION} characters.`,
      );
    }
    const page = fields.get('page') || undefined;
    if (page !== undefined && !PAGE_FILE.test(page)) {
      return this.invalid('Its page is an .html file in the app’s folder, named without a folder.');
    }
    const lead = fields.get('lead') || undefined;
    if (lead !== undefined && !agentTypeIds.includes(lead)) {
      return this.invalid(`Its lead "${lead}" is not an agent type of the office.`);
    }
    const [leads, badLeads] = this.readLeads(fields.get('leads') ?? '', lead, agentTypeIds);
    if (badLeads) return Fail(badLeads);
    const body = lines.slice(end + 1);
    const first = body.findIndex((line) => /^##\s+/.test(line));
    const sections: { heading: string; lines: string[] }[] = [];
    for (const line of first < 0 ? [] : body.slice(first)) {
      const heading = /^##\s+(.*)$/s.exec(line);
      if (heading) sections.push({ heading: heading[1]!, lines: [] });
      else sections.at(-1)!.lines.push(line);
    }
    if (sections.length > MAX_APP_COMMANDS)
      return this.invalid(`An app has at most ${MAX_APP_COMMANDS} commands.`);
    const commands: AppCommand[] = [];
    for (const section of sections) {
      const [command, failure] = this.readCommand(section.heading, section.lines);
      if (failure) return Fail(failure);
      if (commands.some((each) => each.name === command.name)) {
        return this.invalid(`Two commands are called "${command.title}".`);
      }
      commands.push(command);
    }
    if (commands.length === 0 && !page)
      return this.invalid('An app has a page, a command or both.');
    const instructions = (first < 0 ? body : body.slice(0, first)).join('\n').trim();
    return Ok({
      name,
      title,
      description,
      ...(page ? { page } : {}),
      ...(lead ? { lead } : {}),
      ...(leads.length > 0 ? { leads } : {}),
      instructions,
      commands,
    });
  }

  /** The grants an app keeps: only what it has, and only the commands it has. */
  grantsFor(
    manifest: Pick<AppManifest, 'page' | 'lead' | 'commands'>,
    wanted: AppGrants,
  ): AppGrants {
    return {
      page: wanted.page && manifest.page !== undefined,
      lead: wanted.lead && manifest.lead !== undefined,
      tools: wanted.tools && manifest.commands.length > 0,
      automations: wanted.automations && manifest.commands.length > 0,
      commands: manifest.commands
        .map((command) => command.name)
        .filter((name) => wanted.commands.includes(name)),
    };
  }

  /**
   * What an app an agent made may do at first: show its page, hand work to its lead and run each command when the user runs
   * it; not run through people's tools or automations until the user switches that on. When its commands hand work to a
   * lead (it lists `leads`, or a command has `Lead: yes`), handing work to its lead and the commands that start it stay
   * off too, so a page cannot start tasks before the user switches them on in Library › Apps.
   */
  madeGrants(manifest: Pick<AppManifest, 'page' | 'lead' | 'leads' | 'commands'>): AppGrants {
    const handsOff =
      manifest.leads !== undefined || manifest.commands.some((command) => command.lead);
    return this.grantsFor(manifest, {
      page: true,
      lead: !handsOff,
      tools: false,
      automations: false,
      commands: manifest.commands.filter((command) => !command.lead).map((command) => command.name),
    });
  }

  /**
   * The grants an app keeps when it is installed again from its folder: a command whose shell command changed, one that
   * starts its lead now or no longer does, and a new one, start switched off; so does handing work to its lead when its
   * own lead or the other types it may hand work to changed.
   */
  regrant(
    before: Pick<App, 'commands' | 'grants' | 'lead' | 'leads'>,
    after: AppManifest,
  ): AppGrants {
    const kept = after.commands.filter((command) =>
      before.commands.some(
        (old) =>
          old.name === command.name &&
          old.run === command.run &&
          old.lead === command.lead &&
          before.grants.commands.includes(old.name),
      ),
    );
    return this.grantsFor(after, {
      ...before.grants,
      lead:
        before.grants.lead &&
        before.lead === after.lead &&
        this.sameLeads(before.leads, after.leads),
      commands: kept.map((command) => command.name),
    });
  }

  /** Whether two lists of the types an app may hand work to hold the same types. */
  private sameLeads(before: readonly string[] = [], after: readonly string[] = []): boolean {
    return before.length === after.length && before.every((each) => after.includes(each));
  }

  /** Whether a command of the app may hand work to a person of the agent type: its own lead or one of its leads. */
  mayLead(app: Pick<App, 'lead' | 'leads'>, agentTypeId: string): boolean {
    return agentTypeId === app.lead || (app.leads ?? []).includes(agentTypeId);
  }

  /** Whether the app is on the floor: its own floor, or any floor when it is global. */
  availableOn(app: Pick<App, 'floorId' | 'global'>, floorId: string): boolean {
    return app.floorId === floorId || app.global === true;
  }

  /** What its last state command printed on the floor. */
  stateOn(app: Pick<App, 'floorId' | 'state' | 'states'>, floorId: string): string | undefined {
    return floorId === app.floorId ? app.state : app.states?.[floorId];
  }

  /** What the office snapshot carries of a state instead of it: when it was printed, and its first line. */
  private markOf(state: string, at: string): AppStateMark {
    return { at, line: state.split('\n', 1)[0]!.slice(0, MAX_STATE_LINE) };
  }

  /** A run as the console shows it: its note names the app as it is shown. */
  private shownRun(run: AppRun): AppRun {
    const { note } = run;
    if (!note || !('app' in note)) return run;
    return { ...run, note: { ...note, app: this.written.writtenOut(note.app) } };
  }

  /**
   * The app as the office snapshot shows it: without its page or its states, which can be of any size, but with a mark of
   * each state, so a browser knows when to read one again. An app installed before a title with what would not show was
   * refused keeps it, so here it is written out.
   */
  appView(app: App, running: readonly string[]) {
    const {
      pageHtml: _page,
      state: _state,
      states: _states,
      stateAt: _stateAt,
      statesAt: _statesAt,
      ...rest
    } = app;
    // An app kept before the time of its state was recorded has its install time.
    const stateMark =
      app.state === undefined ? undefined : this.markOf(app.state, app.stateAt ?? app.installedAt);
    const stateMarks = Object.fromEntries(
      Object.entries(app.states ?? {}).map(([floorId, state]) => [
        floorId,
        this.markOf(state, app.statesAt?.[floorId] ?? app.installedAt),
      ]),
    );
    return {
      ...rest,
      title: this.written.writtenOut(rest.title),
      runs: rest.runs.map((run) => this.shownRun(run)),
      ...(stateMark ? { stateMark } : {}),
      ...(Object.keys(stateMarks).length > 0 ? { stateMarks } : {}),
      running,
    };
  }

  /** A run's note in words, for the agents and automations that read what a command came to; the console words it itself. */
  noteText(note: AppRunNote): string {
    switch (note.kind) {
      case 'started':
        return `Started its lead: task ${note.taskId}.`;
      case 'appRemoved':
        return 'The app was removed while its command ran, so its lead did not start.';
      case 'nothingPrinted':
        return 'It printed nothing, so its lead did not start.';
      case 'noLead':
        return `${note.app} has no lead, so no lead started.`;
      case 'leadOff':
        return `${note.app} may not hand work to its lead, so its lead did not start.`;
      case 'leadNotAllowed':
        return `Its lead did not start: "${note.agentType}" is not one of the agent types ${note.app} may hand work to.`;
      case 'unknownAgentType':
        return `Its lead did not start: "${note.agentType}" is not an agent type of the office.`;
      case 'agentTypesUnread':
        return 'Its lead did not start: the office could not read its agent types.';
      case 'notStarted':
        return `Its lead did not start: ${note.detail ?? 'the office could not start its task.'}`;
    }
  }

  /**
   * The app after a run on a floor: the run kept with the last ones, and what a state command printed as its state there.
   */
  withRun(
    app: App,
    command: AppCommand,
    run: AppRun,
    printed: string | undefined,
    floorId: string,
  ): App {
    const runs = [...app.runs, { ...run, output: run.output.slice(-MAX_RUN_OUTPUT) }].slice(
      -MAX_APP_RUNS,
    );
    if (!command.state || printed === undefined) return { ...app, runs };
    const changed =
      floorId === app.floorId
        ? { state: printed, stateAt: run.at }
        : {
            states: { ...app.states, [floorId]: printed },
            statesAt: { ...app.statesAt, [floorId]: run.at },
          };
    return { ...app, ...changed, runs };
  }

  /** The app with the walls it hangs on: none is left out. */
  private onWalls(app: App, wallFloors: readonly string[]): App {
    const { wallFloors: _wallFloors, ...rest } = app;
    return wallFloors.length > 0 ? { ...rest, wallFloors } : rest;
  }

  /** Whether the app hangs on the floor's wall: it is on the floor and the floor hung it. */
  onWallOf(app: Pick<App, 'floorId' | 'global' | 'wallFloors'>, floorId: string): boolean {
    return this.availableOn(app, floorId) && (app.wallFloors ?? []).includes(floorId);
  }

  /** The app hung on the floor's wall as a screen, or taken down from it. */
  withWall(app: App, floorId: string, onWall: boolean, now: string): App {
    const others = (app.wallFloors ?? []).filter((each) => each !== floorId);
    return { ...this.onWalls(app, onWall ? [...others, floorId] : others), updatedAt: now };
  }

  /**
   * The app made global, or only on its own floor again: then what it printed on the other floors goes, and so do the
   * other floors' walls.
   */
  withGlobal(app: App, global: boolean, now: string): App {
    if (global) return { ...app, global: true, updatedAt: now };
    const { states: _states, statesAt: _statesAt, global: _global, ...rest } = app;
    const own = (app.wallFloors ?? []).filter((each) => each === app.floorId);
    return { ...this.onWalls(rest, own), updatedAt: now };
  }

  /** A copy of the app on another floor: what it is and what it may do, without its runs, its state or a wall. */
  copyOf(app: App, id: string, floorId: string, now: string): App {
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

  /**
   * What a command that starts its lead printed: the agent type its first line names when that line is `Lead: <type>`
   * with one agent type id (lower-case letters, digits and hyphens), and the request after it; otherwise all it printed
   * is the request, for the app's own lead.
   */
  leadRequest(printed: string): { readonly request: string; readonly agentTypeId?: string } {
    const text = printed.replace(/\r\n/g, '\n').trim();
    const named = /^[Ll][Ee][Aa][Dd]:[ \t]*([a-z0-9-]+)[ \t]*(?:\n|$)/.exec(text);
    if (!named) return { request: text };
    return { agentTypeId: named[1]!, request: text.slice(named[0].length).trim() };
  }

  /** What the app's lead reads before the user's request: the app, what it knows, its commands and its state now. */
  leadBrief(app: App, request: string, floorId = app.floorId): string {
    const state = this.stateOn(app, floorId);
    const commands = app.commands
      .filter((command) => app.grants.commands.includes(command.name))
      .map((command) => `- ${command.title}: \`${command.run}\``);
    return [
      `[App: ${app.title}] You lead the app “${app.title}” on this floor: ${app.description}`,
      ...(app.instructions ? [app.instructions] : []),
      ...(commands.length > 0
        ? [`Its commands, which the user lets run:\n${commands.join('\n')}`]
        : []),
      ...(state ? [`Its state now:\n${state.slice(0, 4000)}`] : []),
      `The user asks:\n${request}`,
    ].join('\n\n');
  }

  /** How an app is written and how it comes onto the floor, written where the place says. */
  appHowTo(place: AppPlace): readonly string[] {
    if (!place.global) return APP_HOW_TO;
    return [
      `1. Write it in a folder of its own, named after it, in the user's apps folder \`${place.folder}\`, with your own ` +
        'tools: it is on every floor, so it is not part of this project.',
      `${APP_MANIFEST_STEP} Its commands run in the folder of the floor it is used on: keep them to what every project has.`,
      APP_PAGE_STEP,
      `${APP_INSTALL_STEP} and \`global: true\`${APP_INSTALL_CHECK}`,
      APP_LIBRARY_STEP,
    ];
  }

  /**
   * What the person who makes an app reads: the user's description, how an app is written, where, and how it comes onto
   * the floor, or onto every floor.
   */
  /**
   * What the person who changes an app reads: which app, the user's request, the folder it lives in, how an app is
   * written, and how the change comes onto the floor.
   */
  buildChangeBrief(app: Pick<App, 'title' | 'name' | 'folder'>, request: string): string {
    return [
      `[Change app] Change the app “${app.title}” (${app.name}) as the user asks:\n\n${request}`,
      [
        `Its folder is \`${app.folder}\`: change its files there, with your own tools. How an app is written:`,
        APP_MANIFEST_STEP,
        APP_PAGE_STEP,
        "Try each changed command in the floor's folder first. Keep its `name`; call the office tool `apps_install` " +
          'with the same folder: it updates the app, and a changed command starts switched off until the user ' +
          'switches it on.',
        'Say in a few sentences what you changed.',
      ].join('\n'),
    ].join('\n\n');
  }

  buildBrief(request: string, place: AppPlace = { global: false }): string {
    return [
      `[New app] Make an app for ${place.global ? 'every floor' : 'this floor'}, as the user describes it:\n\n${request}`,
      ['How to make it:', ...this.appHowTo(place), 'Say in a few sentences what you made.'].join(
        '\n',
      ),
    ].join('\n\n');
  }
}
