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
  /**
   * The folder it would run in, where what it is given names none or only a relative `cwd`. Left out for what acts on
   * something already open.
   */
  readonly folder?: string;
  /**
   * What it would do depends on what stood there when it was asked (a page, a shell), which the same words do not say
   * again: a decision on it is never used for another request.
   */
  readonly onceOnly?: true;
  /** Part of what would happen could not be read, so what is here is never judged as the whole. */
  readonly unread?: true;
  /** Part of it was reported longer than the reviewer is sent, and was not kept. */
  readonly tooLong?: true;
};
