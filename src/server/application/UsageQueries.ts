import { type SlotsView, type UsageReportView, usageQuerySchema } from '#shared/contract/Usage';

import type { Task } from '../domain/models/task/Task';
import type { SlotWatch } from '../domain/services/usage/SlotWatch';
import type { UsageLedger } from '../domain/services/usage/UsageLedger';

/** What the Usage page and the slots popover read: the token report for a period, and the slots now. */
export class UsageQueries {
  constructor(
    private readonly ledger: Pick<UsageLedger, 'report'>,
    private readonly tasks: { all(): readonly Task[] },
    private readonly slotWatch: Pick<SlotWatch, 'view'>,
  ) {}

  /** The report for a query from the address; what it cannot read falls back to this week, every floor. */
  report(raw: unknown): UsageReportView {
    const parsed = usageQuerySchema.safeParse(raw);
    return this.ledger.report(parsed.success ? parsed.data : { period: 'week' }, this.tasks.all());
  }

  slots(): SlotsView {
    return this.slotWatch.view();
  }
}
