import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { EventSourceSecret } from '../../domain/models/EventSource';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { EventSourceSecretsRepository } from './EventSourceSecretsRepository';

/** The digests of the event sources' secrets, apart from the sources: never a secret itself. */
@Injectable()
export class JsonEventSourceSecretsRepository
  extends JsonFileRepository<EventSourceSecret>
  implements EventSourceSecretsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('event-source-secrets.json'));
  }
}
