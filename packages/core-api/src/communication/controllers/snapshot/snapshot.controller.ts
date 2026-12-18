import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { isFailure } from '@jsfsi-core/ts-crossplatform';
import { Controller, Get, InternalServerErrorException } from '@nestjs/common';

import { StorageFailure } from '../../../domain/models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeQueries } from '../../../domain/services/office-queries/OfficeQueries';
import { failureView } from '../commands/commands.mappers';

@Controller('api/snapshot')
export class SnapshotController {
  constructor(private readonly queries: OfficeQueries) {}

  @Get()
  async snapshot(): Promise<OfficeSnapshot> {
    const [snapshot, failure] = await this.queries.snapshot();
    if (isFailure(StorageFailure)(failure))
      throw new InternalServerErrorException(failureView(failure));
    return snapshot;
  }
}
