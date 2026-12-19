import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { KeptScript } from '../../domain/models/KeptScript';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { KeptScriptsRepository } from './KeptScriptsRepository';

/** The kept scripts and the proposals of them; their files are kept apart, by floor. */
@Injectable()
export class JsonKeptScriptsRepository
  extends JsonFileRepository<KeptScript>
  implements KeptScriptsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.path('scripts.json'));
  }
}
