/**
 * The files the office wrote into one floor's harness folder, so a later sync overwrites and prunes only its own and
 * never a file the user authored. Its id is `<floorId>:<home>` (the harness's home folder, e.g. `.claude`).
 */
export type MaterializedSet = {
  readonly id: string;
  /** The paths it wrote, from the floor's folder top (e.g. `.claude/skills/review/SKILL.md`). */
  readonly paths: readonly string[];
  /**
   * The content hash of each file it wrote, by path: a file whose content no longer matches is the user's now, and stays.
   * Records from before hashes have none; their files are compared with what the office would write now.
   */
  readonly hashes?: Readonly<Record<string, string>>;
};
