import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Floor } from '../../domain/models/Floor';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { FloorsRepository } from './FloorsRepository';

/** The floors of the office. */
@Injectable()
export class JsonFloorsRepository extends JsonFileRepository<Floor> implements FloorsRepository {
  constructor(folder: OfficeDataFolder) {
    super(folder.path('floors.json'));
  }
}
