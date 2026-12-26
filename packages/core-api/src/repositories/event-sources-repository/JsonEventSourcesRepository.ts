import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { EventSource } from '../../domain/models/EventSource';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { EventSourcesRepository } from './EventSourcesRepository';

/** The event sources: where programs on this computer may post events for the office (no secret). */
@Injectable()
export class JsonEventSourcesRepository
  extends JsonFileRepository<EventSource>
  implements EventSourcesRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('event-sources.json'));
  }
}
