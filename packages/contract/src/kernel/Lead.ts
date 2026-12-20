/**
 * What a floor's director did, as its seat keeps it. `helped` is the office telling the director a lead looks blocked;
 * `messaged` and `restarted` are what the director did about a lead's task; `started` is a task the director started for
 * the user, `conflict` an overlap of two tasks handed to the director, and `contradiction` a lead told its intended
 * change to the floor's spec may contradict the spec's scenarios.
 */
export type LeadEntryKind =
  | 'seated'
  | 'left'
  | 'gave'
  | 'answered'
  | 'passed'
  | 'proposed'
  | 'helped'
  | 'messaged'
  | 'restarted'
  | 'started'
  | 'conflict'
  | 'contradiction';

/** A floor's lead: the person at the head desk, and since when. */
export type LeadSeat = { readonly staffId: string; readonly since: string };

/**
 * One thing the seat did: seated a person or saw them leave it, gave a task to someone, answered a person's questions or passed them to you,
 * or proposed a rule. The seat keeps it whoever sits there later, so the lead's name is the one at the time.
 */
export type LeadEntry = {
  readonly id: string;
  readonly floorId: string;
  readonly at: string;
  readonly kind: LeadEntryKind;
  readonly leadId: string;
  readonly leadName: string;
  readonly taskId?: string;
  readonly taskTitle?: string;
  /** Who the entry is about: the person given a task or whose questions were answered. */
  readonly staffId?: string;
  /** What was said or decided, in a line. */
  readonly text?: string;
  /** What the entry is remembered by, apart from what it says: the pair of task trees of a `conflict`. */
  readonly key?: string;
};
