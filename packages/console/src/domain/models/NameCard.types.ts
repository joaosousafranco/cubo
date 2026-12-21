import type { CardState } from './OfficeSelectors';
import type { StateDetail } from './TaskTree';

/**
 * The line under a person's name: whom their work is with, as every view says it, while it is with someone; else, on a main
 * task, its short name; on a sub-task, only whom they report to (the lead whose task it is part of). Its tint says where
 * their task stands, in the state every view names.
 */
export type NameCard =
  | { readonly state: CardState; readonly with: Extract<StateDetail, { kind: 'with' }> }
  | { readonly state: CardState; readonly title: string }
  | { readonly state: CardState; readonly reportsTo: string };
