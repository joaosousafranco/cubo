import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { App } from '../../domain/models/App';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { AppsRepository } from './AppsRepository';

/** The floors' apps. */
@Injectable()
export class JsonAppsRepository extends JsonFileRepository<App> implements AppsRepository {
  constructor(folder: OfficeDataFolder) {
    super(folder.path('apps.json'));
  }
}
