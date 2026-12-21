import type { CardState } from './OfficeSelectors';

/**
 * The line under a person's name: on a main task, its short name; on a sub-task, only whom they report to (the lead whose
 * task it is part of). Its tint says where their task stands, in the state every view names.
 */
export type NameCard =
  | { readonly state: CardState; readonly title: string }
  | { readonly state: CardState; readonly reportsTo: string };
