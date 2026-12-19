import type { AutonomyPreset } from './Autonomy';
import type { FolderAccessQuestion } from './FolderAccess';
import type { NotebookKind } from './Notebook';

/** The fewest and most minutes between a starter loop's rounds: every few minutes up to once a day. */
export const LOOP_MINUTES = { min: 1, max: 1440 } as const;

/** The most people a starter team proposes. */
export const MAX_STARTER_HIRES = 6;

/** The most notebook entries a starter team proposes. */
export const MAX_STARTER_NOTES = 5;

/** The most requirements a starter team proposes for the floor's first spec. */
export const MAX_STARTER_REQUIREMENTS = 8;

/**
 * Where a floor's onboarding interview stands. A new floor waits for it; once the user sets the floor up from it or
 * skips it, it is done, with what the office found in the folder when it read it.
 */
export type FloorInterview =
  | { readonly state: 'pending' }
  | {
      readonly state: 'done';
      readonly at: string;
      readonly outcome: 'accepted' | 'skipped';
      readonly found?: string;
    };

/** What the office read in the folder: what it found, the files it read and the questions it asks. */
export type InterviewReading = {
  readonly found: string;
  readonly read: readonly string[];
  readonly questions: readonly string[];
  /** The files the office went on without because the person's account may not read them, with the fix. */
  readonly skipped?: FolderAccessQuestion;
};

/** The user's answer to one of the interview's questions. */
export type InterviewAnswer = { readonly question: string; readonly answer: string };

/** Someone the starter team hires: their agent type, the department they sit in and why. */
export type StarterHire = {
  readonly agentTypeId: string;
  readonly department: string;
  readonly reason: string;
};

/** Work the floor does again and again: the instruction and how many minutes apart. */
export type StarterLoop = {
  readonly instruction: string;
  readonly everyMinutes: number;
  readonly reason: string;
};

/** The floor's first task, and the playbook it follows when one fits. */
export type StarterTask = {
  readonly title: string;
  readonly prompt: string;
  readonly reason: string;
  readonly playbookId?: string;
};

/** What a new person on the floor should know, as the interview read it in the folder: the floor notebook's first entries. */
export type StarterNote = { readonly kind: NotebookKind; readonly text: string };

/**
 * A requirement of the floor's first spec, as the interview read it in the folder: the capability it belongs to, what it
 * must do and one scenario that shows it. Switched off (`on: false`), the floor is set up without it.
 */
export type StarterRequirement = {
  readonly capability: string;
  readonly title: string;
  readonly statement: string;
  readonly when: string;
  readonly then: string;
  readonly on?: boolean;
};

/**
 * What the office proposes for a new floor: who to hire, how freely they work, a loop, a first task, the notebook's first
 * entries and a first draft of the floor's spec.
 */
export type StarterTeam = {
  readonly hires: readonly StarterHire[];
  readonly autonomy: { readonly preset: AutonomyPreset; readonly reason: string };
  readonly loop?: StarterLoop;
  readonly firstTask?: StarterTask;
  readonly notes?: readonly StarterNote[];
  readonly spec?: readonly StarterRequirement[];
};
