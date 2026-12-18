import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { ActingRecord } from '../../domain/services/acting-log/ActingLog';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { ActingRecordsRepository } from './ActingRecordsRepository';

/** What people did on the user's behalf. */
@Injectable()
export class JsonActingRecordsRepository
  extends JsonFileRepository<ActingRecord>
  implements ActingRecordsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.path('acting.json'));
  }
}
