import type { ReviewFailureCause } from '@cubo/contract/kernel/RuleReview';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Browser } from './Browser';
import type { Harness } from './Harness';
import type { ReviewInput } from './ReviewInput';
import {
  PAGE_ADDRESS,
  UNCHECKED_WEB_TOOLS,
  UNJUDGED_HARNESS_IDS,
  WEB_ADDRESS_KEYS,
} from './RuleReviewPolicy';

/**
 * The requests that go to the person without any model being asked about them, on a floor with rules written as
 * sentences, for what they are rather than for what they hold.
 */
@Injectable()
export class UncheckedRequests {
  constructor(private readonly browser: Browser) {}

  /** Why a request of a task on this harness is not checked, if it is not. No harness: one the office does not know. */
  causeFor(
    harness: Harness | undefined,
    input: ReviewInput | undefined,
  ): ReviewFailureCause | undefined {
    const { manual, plan } = harness?.modeMap ?? {};
    if (!harness || (!manual && !plan) || UNJUDGED_HARNESS_IDS.includes(harness.id))
      return 'harness';
    // Temporary: acting on a web page is not checked yet. Take this out with `UNCHECKED_WEB_TOOLS`.
    return this.actsOnAPage(input) ? 'web-action' : undefined;
  }

  /** One of the office's own web tools that acts on a page, going to an address that runs on one included. */
  private actsOnAPage(input: ReviewInput | undefined): boolean {
    const tool = input?.onceOnly ? input.tool : undefined;
    if (!tool) return false;
    if (UNCHECKED_WEB_TOOLS.includes(tool)) return true;
    const key = WEB_ADDRESS_KEYS[tool];
    if (!key) return false;
    const to = this.addressIn(input?.input, key);
    return to === undefined || !PAGE_ADDRESS.test(this.browser.addressOf(to));
  }

  private addressIn(given: unknown, key: string): string | undefined {
    if (typeof given !== 'object' || given === null) return undefined;
    const value: unknown = Object.entries(given).find(([name]) => name === key)?.[1];
    return typeof value === 'string' ? value : undefined;
  }
}
