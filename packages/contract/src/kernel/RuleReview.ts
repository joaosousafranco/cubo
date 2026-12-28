/** What the rule reviewer's check of a request came to; the office derives it from the rules the reviewer named. */
export const REVIEW_VERDICTS = ['none', 'block', 'ask', 'failed'] as const;

export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

/** Why a check came to no verdict. */
export const REVIEW_FAILURE_CAUSES = [
  'timeout',
  'cancelled',
  'error',
  'sign-in',
  'unreadable',
  'budget',
  // The request is longer than the reviewer is sent: no part of it is judged.
  'too-long',
  // What would run did not reach the office, so no model is asked.
  'missing',
  // No rule applied to what was sent, and something was hidden from it.
  'hidden',
  // The task's harness does not say enough of what it asks, or has no mode in which it asks: no model is asked.
  'harness',
  // An action on a web page: not checked yet, so no model is asked.
  'web-action',
  // What the request is about (a terminal's screen) kept changing while it was checked.
  'changed',
  // The reviewer could not tell what the action does.
  'unclear',
  // No rule applied, and the request holds characters that show nothing or reorder text.
  'invisible',
  // Keys typed where a password is asked for, or a command written to take one: no model is asked.
  'password',
] as const;

export type ReviewFailureCause = (typeof REVIEW_FAILURE_CAUSES)[number];

/** One check of a request by the rule reviewer. */
export type PermissionReview = {
  readonly verdict: ReviewVerdict;
  /** The reviewer's own words, cut and with secrets hidden; none for a failed check. */
  readonly reason?: string;
  /** The reason copied the action's text, so none of it is kept. */
  readonly reasonWithheld?: true;
  readonly cause?: ReviewFailureCause;
  /** The harness that was asked; left out when nothing was. */
  readonly harnessId?: string;
  /** Left out: the harness's default model. */
  readonly model?: string;
  readonly ms: number;
  readonly tokens?: { readonly input: number; readonly output: number };
  /** The decision on the same request in this task, used again. */
  readonly cached?: true;
  /** The checks a task and its sub-tasks have used of those they share, this one included. */
  readonly checks?: { readonly used: number; readonly limit: number };
  /** A failed check: the sentences of the rules that block, which this request was not held against in full. */
  readonly unchecked?: readonly string[];
  /**
   * The sentences of the asking rules the reviewer named though it could not tell what runs. Only with verdict `failed`
   * and cause `unclear`, on a floor that also has blocking rules, beside `unchecked`.
   */
  readonly mayApply?: readonly string[];
};
