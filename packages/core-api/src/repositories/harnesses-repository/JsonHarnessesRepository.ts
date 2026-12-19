import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Harness } from '../../domain/models/Harness';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { HarnessesRepository } from './HarnessesRepository';

/** The ACP harnesses agents run on. */
@Injectable()
export class JsonHarnessesRepository
  extends JsonFileRepository<Harness>
  implements HarnessesRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('harnesses.json'));
  }
}
