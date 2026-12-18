import type { Notice } from '@cubo/contract/contract/Notices';
import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';

import type { Decision } from './Attention';

/** How far back a catch-up looks: since you last left the office, the last four hours, or the last day. */
export const CATCH_UP_RANGES = ['left', 'hours', 'day'] as const;

export type CatchUpRange = (typeof CATCH_UP_RANGES)[number];

/** The name the browser keeps when you last left the office under. */
export const LEFT_AT = 'leftAt';

/** Something that waits for you now, whenever it started. */
export type Waiting =
  | { readonly kind: 'decision'; readonly decision: Exclude<Decision, { kind: 'failed' }> }
  | { readonly kind: 'packet'; readonly task: TaskView }
  | { readonly kind: 'playbook'; readonly task: TaskView };

/** An automation's rounds since then. */
export type Loop = {
  readonly task: TaskView;
  readonly worked: number;
  readonly quiet: number;
  readonly missed: number;
  readonly tokens: number;
};

export type Problem =
  | { readonly kind: 'failed'; readonly task: TaskView }
  | { readonly kind: 'restarted'; readonly notice: Notice & { readonly kind: 'health' } };

export type CatchUp = {
  readonly waiting: readonly Waiting[];
  /** Work that ended since then: delivered, kept or dropped, the latest first. */
  readonly ended: readonly TaskView[];
  readonly loops: readonly Loop[];
  readonly problems: readonly Problem[];
};
