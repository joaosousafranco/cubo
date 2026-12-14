/** A command of an app: one of the project's own shell commands, run in the floor's folder with no model. */
export type AppCommand = {
  /** Its id within the app, from its title. */
  readonly name: string;
  readonly title: string;
  /** The shell command, as written in the APP.md. */
  readonly run: string;
  /** What it prints becomes the app's live state, which its page shows. */
  readonly state: boolean;
};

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

/** Who ran an app's command. */
export const APP_RUNNERS = ['you', 'tool', 'automation'] as const;

export type AppRunner = (typeof APP_RUNNERS)[number];

/** A command's run: when, by whom, whether it succeeded and the end of what it printed. */
export type AppRun = {
  readonly command: string;
  readonly at: string;
  readonly by: AppRunner;
  readonly ok: boolean;
  readonly output: string;
};

/** The runs an app keeps, newest last. */
export const MAX_APP_RUNS = 10;
/** How much of a run's output an app keeps. */
export const MAX_RUN_OUTPUT = 4000;
/** How much of what a state command printed the app keeps as its state. */
export const MAX_APP_STATE = 20_000;
/** The most commands an app has. */
export const MAX_APP_COMMANDS = 12;
