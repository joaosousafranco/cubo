import {
  type SlotsView,
  type UsageReportView,
  usageQuerySchema,
} from '@cubo/contract/contract/Usage';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SlotWatch } from '../slot-watch/SlotWatch';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageLedger } from '../usage-ledger/UsageLedger';

/** What the Usage page and the slots popover read: the token report for a period, and the slots now. */
@Injectable()
export class UsageQueries {
  constructor(
    private readonly ledger: UsageLedger,
    private readonly tasks: TaskJournal,
    private readonly slotWatch: SlotWatch,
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
