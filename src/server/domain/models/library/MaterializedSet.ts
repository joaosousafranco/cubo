/**
 * The files the office wrote into one floor's harness folder, so a later sync overwrites and prunes only its own and
 * never a file the user authored. Its id is `<floorId>:<home>` (the harness's home folder, e.g. `.claude`).
 */
export type MaterializedSet = {
  readonly id: string;
  /** The paths it wrote, from the floor's folder top (e.g. `.claude/skills/review/SKILL.md`). */
  readonly paths: readonly string[];
};

/** The id under which a floor's materialized set for a home folder is kept. */
export function materializedId(floorId: string, home: string): string {
  return `${floorId}:${home}`;
}
