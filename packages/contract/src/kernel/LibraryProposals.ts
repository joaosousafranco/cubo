/** The most agent types one task proposes. */
export const MAX_TYPE_PROPOSALS = 5;
/** The most skills one task proposes. */
export const MAX_SKILL_PROPOSALS = 10;
/**
 * Where in its folder an agent writes a skill it means to propose: `<SKILL_STAGING>/<id>/SKILL.md`, with any scripts,
 * references or templates beside it. Ignored by git, and apart from `.cubo/skills`, which holds a project's own skills.
 */
export const SKILL_STAGING = '.cubo/proposals/skills';

/** What a proposed skill or agent type is: a library entry a task wrote, which waits for you to keep or drop it. */
export const PROPOSAL_KINDS = ['agentType', 'skill'] as const;

export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

/** Who proposed it: the task, and the person, that wrote it. The office sets this, never the text. */
export type LibraryProposal = {
  readonly taskId: string;
  readonly taskTitle: string;
  readonly name?: string;
};
