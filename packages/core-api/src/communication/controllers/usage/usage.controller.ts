import type { SlotsView, UsageReportView } from '@cubo/contract/contract/Usage';
import { SafeQuery } from '@jsfsi-core/ts-nestjs';
import { Controller, Get } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageQueries } from '../../../domain/services/usage-queries/UsageQueries';
import { UsageQuery } from './models/usage-query.model';

@Controller('api')
export class UsageController {
  constructor(private readonly usage: UsageQueries) {}

  @Get('usage')
  report(@SafeQuery(UsageQuery) query: UsageQuery): UsageReportView {
    return this.usage.report(query);
  }

  @Get('slots')
  slots(): SlotsView {
    return this.usage.slots();
  }
}
