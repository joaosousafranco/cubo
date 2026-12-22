import type { TaskNeed } from '@cubo/contract/kernel/TaskStates';

/** How a bubble looks: at work, asking for the user's hand, done, failed, or just hired. */
export type BubbleTone = 'work' | 'hand' | 'done' | 'failed' | 'new';

/**
 * What a person's bubble says, as a text key and its values; the drawing words it in the user's language. At work it
 * gives a live detail; otherwise the task's state, and, when it needs the user, what for.
 */
export type PersonBubble =
  | { readonly tone: 'work'; readonly says: 'thinking' }
  | { readonly tone: 'work'; readonly says: 'compacting' }
  | { readonly tone: 'work'; readonly says: 'step'; readonly step: string }
  | { readonly tone: 'work'; readonly says: 'operation'; readonly operation: string }
  | { readonly tone: 'work'; readonly says: 'nextRound'; readonly at: string }
  | {
      readonly tone: 'work';
      readonly says: 'with';
      /** Whom the work is with: the first colleague its part is with, or its lead, and how many more. */
      readonly name: string;
      readonly more: number;
    }
  | { readonly tone: 'work'; readonly says: 'finishing' | 'merging' | 'monitoring' }
  | {
      readonly tone: 'hand';
      readonly says: 'needsYou';
      readonly need: 'approve';
      readonly title: string;
    }
  | {
      readonly tone: 'hand';
      readonly says: 'needsYou';
      readonly need: Exclude<TaskNeed, 'approve'>;
    }
  | { readonly tone: 'done'; readonly says: 'readyForReview' }
  | { readonly tone: 'failed'; readonly says: 'failed' }
  | { readonly tone: 'new'; readonly says: 'new' };

/** How long a person the office hired by itself shows as just hired. */
export const NEW_HIRE_MS = 10 * 60_000;
