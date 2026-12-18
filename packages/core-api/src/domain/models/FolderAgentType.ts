/** An agent a floor's folder defines for its harnesses (`.claude/agents/<name>.md`): read-only in the office. */
export type FolderAgentType = {
  readonly id: string;
  readonly description: string;
  /** The model it asks for, as the file names it. */
  readonly model?: string;
  /** What it is told: the file after its frontmatter. */
  readonly instructions: string;
  /** Its file, from the folder's top. */
  readonly path: string;
};
