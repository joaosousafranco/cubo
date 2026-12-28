import type { CommandRefusal } from './CommandRefusal';

/** A command of an app: one of the project's own shell commands, run in the floor's folder with no model. */
export type AppCommand = {
  /** Its id within the app, from its title. */
  readonly name: string;
  readonly title: string;
  /** The shell command, as written in the APP.md. */
  readonly run: string;
  /** What it prints becomes the app's live state, which its page shows. */
  readonly state: boolean;
  /** What it prints, when it succeeds, is a request for the app's lead: a lead task starts with it. */
  readonly lead?: boolean;
};

/** The env var a command reads the input its page gave it from. */
export const APP_INPUT_VARIABLE = 'CUBO_INPUT';
/** The longest input a page may give a command. */
export const MAX_APP_INPUT = 200;

/**
 * What the user let an app do, each switched on its own at install: run each of its commands, show its page, hand work to
 * its lead, let people on the floor run its commands through their tools, and let automations run them.
 */
export type AppGrants = {
  readonly page: boolean;
  readonly lead: boolean;
  readonly tools: boolean;
  readonly automations: boolean;
  /** Its commands the user lets run, by name. */
  readonly commands: readonly string[];
};

/**
 * The mark the console puts on a run the person started themselves, with its Run button or its command palette. A run
 * without it, or with any other, is not the person's: the limits are read before it starts.
 */
export const PERSON_RUN_MARK = 'person';

/** Who ran an app's command: you, its page asking without a click of yours, a person's tool or an automation. */
export const APP_RUNNERS = ['you', 'page', 'tool', 'automation'] as const;

export type AppRunner = (typeof APP_RUNNERS)[number];

/** A command's run: when, by whom, whether it succeeded and the end of what it printed. */
export type AppRun = {
  readonly command: string;
  readonly at: string;
  readonly by: AppRunner;
  readonly ok: boolean;
  readonly output: string;
  /**
   * What else came of it: for a command that starts its lead, whether the lead started and why not. Data stored before
   * the note was typed may hold a plain string here instead: the console hides it, so read it as unknown, not as a note.
   */
  readonly note?: AppRunNote;
  /** Why the office did not start it, when it refused. */
  readonly refused?: CommandRefusal;
};

/**
 * What came of handing a command's output to its lead, as a reason the console words in the user's language: the office
 * does not write the sentence. `detail` is a refusal the office itself worded, shown as it is.
 */
export type AppRunNote =
  | { readonly kind: 'started'; readonly taskId: string }
  | { readonly kind: 'appRemoved' }
  | { readonly kind: 'nothingPrinted' }
  | { readonly kind: 'noLead'; readonly app: string }
  | { readonly kind: 'leadOff'; readonly app: string }
  | { readonly kind: 'leadNotAllowed'; readonly app: string; readonly agentType: string }
  | { readonly kind: 'unknownAgentType'; readonly agentType: string }
  | { readonly kind: 'agentTypesUnread' }
  | { readonly kind: 'notStarted'; readonly detail?: string };

/** Every kind of an `AppRunNote`, for readers that check a stored note: a kind added to one and not the other does not compile. */
export const APP_RUN_NOTE_KINDS = [
  'started',
  'appRemoved',
  'nothingPrinted',
  'noLead',
  'leadOff',
  'leadNotAllowed',
  'unknownAgentType',
  'agentTypesUnread',
  'notStarted',
] as const satisfies readonly AppRunNote['kind'][];

type MissingNoteKinds = Exclude<AppRunNote['kind'], (typeof APP_RUN_NOTE_KINDS)[number]>;
/** Compile-time proof that `APP_RUN_NOTE_KINDS` lists every kind of `AppRunNote`: it is `never` when one is missing. */
export const NO_NOTE_KIND_MISSING: [MissingNoteKinds] extends [never] ? true : never = true;

/**
 * What the office snapshot carries of an app's state on a floor, instead of the state itself: when its state command
 * last printed it (it changes with each print) and its first line. A page reads the whole state with `apps.state`.
 */
export type AppStateMark = { readonly at: string; readonly line: string };

/** How much of a state's first line its mark carries. */
export const MAX_STATE_LINE = 200;

/** The runs an app keeps, newest last. */
export const MAX_APP_RUNS = 10;
/** How much of a run's output an app keeps. */
export const MAX_RUN_OUTPUT = 4000;
/** The most app screens a floor's wall holds. */
export const MAX_WALL_SCREENS = 3;
/** The most commands an app has. */
export const MAX_APP_COMMANDS = 12;
