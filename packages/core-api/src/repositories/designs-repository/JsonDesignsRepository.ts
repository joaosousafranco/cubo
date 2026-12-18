import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Design } from '../../domain/models/Design';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { DesignsRepository } from './DesignsRepository';

/** The mock-ups and decks. */
@Injectable()
export class JsonDesignsRepository extends JsonFileRepository<Design> implements DesignsRepository {
  constructor(folder: OfficeDataFolder) {
    super(folder.path('designs.json'));
  }
}
