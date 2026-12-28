import type { CommandRefusal } from './CommandRefusal';

/** Who does a step of a playbook: the people of an agent type, or you. */
export type PlaybookWho =
  { readonly kind: 'agentType'; readonly agentTypeId: string } | { readonly kind: 'you' };

/** The gate that takes every check of the floor's rules, rather than one by its title. */
export const ALL_CHECKS = 'checks';

export type PlaybookStep = {
  readonly title: string;
  readonly who: PlaybookWho;
  /** What must be true to move on: a check from the floor's rules, by its title, or every check ({@link ALL_CHECKS}). */
  readonly gate?: string;
  readonly instructions: string;
};

/** The floors a playbook is for: any, git repositories only, or plain folders only. */
export const PLAYBOOK_FLOORS = ['any', 'git', 'folder'] as const;

export type PlaybookFloors = (typeof PLAYBOOK_FLOORS)[number];

export const MAX_PLAYBOOK_STEPS = 10;
/** The most times a failing gate may send work back before it comes to you. */
export const MAX_SEND_BACKS = 5;

/**
 * How a task's playbook stands: a step under way, your step (a seat for you, or a gate that kept failing), or done.
 */
export const PLAYBOOK_STATES = ['running', 'yourStep', 'blocked', 'done'] as const;

export type PlaybookState = (typeof PLAYBOOK_STATES)[number];

/** A step that was done: who did it, and what its gate said. */
export type StepRecord = {
  readonly step: number;
  readonly at: string;
  readonly staffId?: string;
  /** How many times its gate sent the work back. */
  readonly sentBack: number;
  readonly gate?: { readonly passed: boolean; readonly output: string };
  /** You moved it on yourself. */
  readonly byYou?: boolean;
};

/** How a playbook did on the tasks that followed it. */
export type PlaybookRecord = {
  /** Tasks that followed it. */
  readonly runs: number;
  /** Of those, the ones that got to the end. */
  readonly done: number;
  /** Of those done, the ones that never needed you beyond the seats meant for you. */
  readonly untouched: number;
  /** The tokens a task that got to the end took, the middle one of them. */
  readonly medianTokens?: number;
};

/** A check of a gate the office would not start, and why. */
export type RefusedCheck = { readonly check: string; readonly why: CommandRefusal };

/** A task that follows a playbook: its steps as they were when it started, where it is, and what was done. */
export type TaskPlaybook = {
  readonly playbookId: string;
  readonly title: string;
  readonly steps: readonly PlaybookStep[];
  /** The step under way, from 0. */
  readonly step: number;
  /** How many times the gate sent the step under way back. */
  readonly sentBack: number;
  readonly maxSendBacks: number;
  readonly state: PlaybookState;
  readonly done: readonly StepRecord[];
  /** What the person before said when they handed the work over, for whoever takes the next step. */
  readonly handover?: string;
  /** What the gate printed when it kept failing, or the checks it could not run. */
  readonly blockedBy?: string;
  /** The checks of the step's gate the office would not start, when the step waits with any. */
  readonly refusedChecks?: readonly RefusedCheck[];
  /** How many times the work needed you beyond the seats meant for you. */
  readonly touches: number;
};
