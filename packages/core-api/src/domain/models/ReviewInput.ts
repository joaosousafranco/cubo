/**
 * The whole of what a request would do, as its asker says it, for the rule reviewer alone: nothing of it is cut. It
 * travels beside the `PermissionRequest`, never on it, so it is not stored, sent to the console or told to an agent.
 * Each part keeps its name when the reviewer reads it, so words about the action cannot pass for what it runs.
 */
export type ReviewInput = {
  /** Words about the action; an agent may have written them. */
  readonly title: string;
  /** The tool, when the asker names it apart. */
  readonly tool?: string;
  /** What the tool is given. */
  readonly input?: unknown;
  /** What it would show or write; a change to a file as a diff with its path, old text and new text. */
  readonly content?: readonly unknown[];
  /** The files it names. */
  readonly locations?: readonly unknown[];
};
