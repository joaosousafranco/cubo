/** How a name card's task line is tinted: at work, needing the user, done, failed, or quiet (queued or stopped). */
export type CardTone = 'work' | 'hand' | 'done' | 'failed' | 'quiet';

/**
 * The line under a person's name: on a main task, its short name; on a sub-task, only whom they report to (the lead whose
 * task it is part of). Its tint says where their task stands.
 */
export type NameCard =
  | { readonly tone: CardTone; readonly title: string }
  | { readonly tone: CardTone; readonly reportsTo: string };
