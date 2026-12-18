import { CheckCommands } from './CheckCommands';

/** Runs an app's commands: as checks run, but with no limit on what they print, so all of it reaches the app. */
export abstract class AppCommands extends CheckCommands {}
