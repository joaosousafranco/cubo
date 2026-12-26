/** How long the office waits for a tool to say its version, in milliseconds. */
export const VERSION_TIMEOUT_MS = 2000;

/** Where a tool of the catalogue stands on this computer: on the `PATH`, not there, or not possible to look. */
export type ToolState = 'installed' | 'missing' | 'unreadable';

/** One tool of the catalogue, by name and version only: never a path, a user name or an environment value. */
export type ToolStatus = {
  readonly name: string;
  readonly state: ToolState;
  /** What the tool said its version is; left out when it said nothing the office could read. */
  readonly version?: string;
};

/** The tools the office knows, and what the last check found; the same on every floor, because tools belong to the machine. */
export type ToolsSnapshot = {
  /** When the last check ended; left out before the first one has. */
  readonly checkedAt?: string;
  /** In the catalogue's order. */
  readonly tools: readonly ToolStatus[];
};

const READABLE_VERSION = /^[0-9A-Za-z.+~:_-]{1,40}$/;

/** What a version text may hold before it goes into a card, a prompt or a message: it came from a program's output. */
export class ToolVersionTexts {
  /** The text itself when it is one version-like word of at most 40 characters, else nothing (shown as unknown). */
  readable(text: string | undefined): string | undefined {
    return text !== undefined && READABLE_VERSION.test(text) ? text : undefined;
  }
}
