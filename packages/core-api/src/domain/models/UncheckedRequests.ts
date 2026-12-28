import type { ReviewFailureCause } from '@cubo/contract/kernel/RuleReview';
import { Injectable } from '@nestjs/common';

import type { Harness } from './Harness';
import type { ReviewInput } from './ReviewInput';
import { UNCHECKED_WEB_TOOLS, UNJUDGED_HARNESS_IDS } from './RuleReviewPolicy';

/**
 * The requests that go to the person without any model being asked about them, on a floor with rules written as
 * sentences, for what they are rather than for what they hold.
 */
@Injectable()
export class UncheckedRequests {
  /** Why a request of a task on this harness is not checked, if it is not. No harness: one the office does not know. */
  causeFor(
    harness: Harness | undefined,
    input: ReviewInput | undefined,
  ): ReviewFailureCause | undefined {
    const { manual, plan } = harness?.modeMap ?? {};
    if (!harness || (!manual && !plan) || UNJUDGED_HARNESS_IDS.includes(harness.id))
      return 'harness';
    // Temporary: acting on a web page is not checked yet. Take this out with `UNCHECKED_WEB_TOOLS`.
    return input?.onceOnly && input.tool && UNCHECKED_WEB_TOOLS.includes(input.tool)
      ? 'web-action'
      : undefined;
  }
}
