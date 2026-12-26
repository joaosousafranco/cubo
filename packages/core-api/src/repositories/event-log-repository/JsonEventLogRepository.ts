import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { EventLog } from '../../domain/models/EventSource';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { EventLogRepository } from './EventLogRepository';

/** What the office keeps of each source's events: the ids seen in the last 24 hours as digests, the history, and what waited for a round. */
@Injectable()
export class JsonEventLogRepository
  extends JsonFileRepository<EventLog>
  implements EventLogRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('event-log.json'));
  }
}
