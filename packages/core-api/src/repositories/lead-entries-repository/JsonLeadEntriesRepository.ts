import type { LeadEntry } from '@cubo/contract/kernel/Lead';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { LeadEntriesRepository } from './LeadEntriesRepository';

/** The floor leads' desk entries. */
@Injectable()
export class JsonLeadEntriesRepository
  extends JsonFileRepository<LeadEntry>
  implements LeadEntriesRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.path('lead.json'));
  }
}
