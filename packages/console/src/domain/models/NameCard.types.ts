import type { TaskState } from '@cubo/contract/kernel/TaskStates';

/**
 * The line under a person's name: on a main task, its short name; on a sub-task, only whom they report to (the lead whose
 * task it is part of). Its tint says where their task stands, in the state every view names.
 */
export type NameCard =
  | { readonly state: TaskState; readonly title: string }
  | { readonly state: TaskState; readonly reportsTo: string };
