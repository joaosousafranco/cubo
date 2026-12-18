import type { LimitTarget, RuleKind } from '@cubo/contract/kernel/Rules';

/** Who proposed a rule that is not yours: a person, from one of their tasks. */
export type RuleProposer = { readonly name: string; readonly taskId?: string };

/**
 * How work must be done. A limit is enforced (the office refuses a matching edit or command before anyone sees it); a check
 * gates a step (a command that must pass before a review packet); an instruction guides every matching task. Each applies
 * by scope: the whole office, one floor, or one agent type (on one floor, or everywhere).
 */
export type Rule = {
  readonly id: string;
  readonly kind: RuleKind;
  readonly title: string;
  /** The instruction; the limit's pattern; the check's command. */
  readonly text: string;
  /** What a limit stops. */
  readonly limitOn?: LimitTarget;
  /** Left out: every floor. */
  readonly floorId?: string;
  /** Left out: every agent type. */
  readonly agentTypeId?: string;
  /** Left out: you. */
  readonly proposedBy?: RuleProposer;
  /** Proposed and waiting for your OK; it does nothing until then. */
  readonly suggested?: boolean;
  /** Switched off; it does nothing. */
  readonly off?: boolean;
  readonly builtIn: boolean;
  readonly createdAt: string;
};

export const MAX_RULES = 300;
/** The rules every office starts with. Their text is fixed; each can be switched off. */
export const BUILT_IN_RULES: readonly Rule[] = [
  {
    id: 'builtin:force-push',
    kind: 'limit',
    limitOn: 'command',
    title: 'Never force-push',
    text: 'git push*--force',
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin:force-push-short',
    kind: 'limit',
    limitOn: 'command',
    title: 'Never force-push (short flag)',
    text: 'git push* -f',
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin:wipe',
    kind: 'limit',
    limitOn: 'command',
    title: 'Never delete folder trees',
    text: 'rm -rf',
    off: true,
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin:parallelize',
    kind: 'instruction',
    title: 'Parallelize with specialised colleagues',
    text: 'When part of the task fits another agent type better (an analyst, a tester, a designer...), give that part to a colleague with the office tools and carry on with yours while they work, instead of doing everything yourself.',
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin:integrations',
    kind: 'instruction',
    title: 'Use your harness’s integrations and MCP tools',
    text: 'Use what your harness and its MCP servers offer (issue trackers, repositories, documentation, browsers) to find out what you need, instead of guessing or asking the user for what you can look up yourself.',
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];
/** Where a rule is asked to apply: a task's floor and agent type. */
export type RulePlace = { readonly floorId: string; readonly agentTypeId: string };
