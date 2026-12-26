/** Decides whether a found program may be run: only one in a trusted install folder, never one in the office's own. */
export abstract class ToolPathTrust {
  /** Whether the program at this path, with its links resolved, may be run for its version. */
  abstract trusts(path: string): Promise<boolean>;
}
