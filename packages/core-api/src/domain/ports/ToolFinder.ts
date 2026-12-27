/** Where a command stands: on the `PATH`, not there, or the office could not look at part of it. */
export type ToolPresence = 'found' | 'missing' | 'unreadable';

/** Looks for commands on this computer's `PATH`, with the system's own rules, without running any of them. */
export abstract class ToolFinder {
  /** The system this finder looks on: which commands the catalogue gives, and which rules decide a command's file. */
  abstract readonly platform: NodeJS.Platform;

  /** Each command's presence. A command is `unreadable` when it was not found and a place that could hold it could not be read. */
  abstract find(commands: readonly string[]): Promise<ReadonlyMap<string, ToolPresence>>;

  /**
   * Reads again where commands are, after an install: a running program does not see what an installer has just added
   * to the `PATH` on Windows.
   */
  abstract refresh(): Promise<void>;

  /** The full path of the command, as the office alone uses it to run it; nothing when it is not found. */
  abstract locate(command: string): Promise<string | undefined>;
}
