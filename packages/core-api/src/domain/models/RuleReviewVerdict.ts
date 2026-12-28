import type { PermissionReview } from '@cubo/contract/kernel/RuleReview';

import type { Rule } from './Rule';

/** What the rule reviewer's check of a request came to. */
export type RuleReviewVerdict =
  /** Nothing to check: the request goes on as it would with no rules written as sentences. */
  | { readonly kind: 'off' }
  | { readonly kind: 'none'; readonly review: PermissionReview }
  | { readonly kind: 'block' | 'ask'; readonly rule: Rule; readonly review: PermissionReview }
  /** No verdict: never taken for "no rule applies". */
  | { readonly kind: 'failed'; readonly review: PermissionReview };
