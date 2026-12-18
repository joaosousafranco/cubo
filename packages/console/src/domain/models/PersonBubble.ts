/** How a bubble looks: at work, asking for the user's hand, done, failed, or just hired. */
export type BubbleTone = 'work' | 'hand' | 'done' | 'failed' | 'new';

/** What a person's bubble says, as a text key and its values; the drawing words it in the user's language. */
export type PersonBubble =
  | { readonly tone: 'work'; readonly says: 'thinking' }
  | { readonly tone: 'work'; readonly says: 'compacting' }
  | { readonly tone: 'work'; readonly says: 'step'; readonly step: string }
  | { readonly tone: 'work'; readonly says: 'operation'; readonly operation: string }
  | { readonly tone: 'work'; readonly says: 'nextRound'; readonly at: string }
  | { readonly tone: 'work'; readonly says: 'waitingFor'; readonly who: string }
  | { readonly tone: 'hand'; readonly says: 'approve'; readonly title: string }
  | { readonly tone: 'hand'; readonly says: 'question' | 'needsYou' }
  | { readonly tone: 'done'; readonly says: 'done' }
  | { readonly tone: 'failed'; readonly says: 'failed' }
  | { readonly tone: 'new'; readonly says: 'new' };

/** How long a person the office hired by itself shows as just hired. */
export const NEW_HIRE_MS = 10 * 60_000;
