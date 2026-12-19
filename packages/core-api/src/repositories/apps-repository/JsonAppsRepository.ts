import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { App } from '../../domain/models/App';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { AppsRepository } from './AppsRepository';

/** The floors' apps. */
@Injectable()
export class JsonAppsRepository extends FloorSplitRepository<App> implements AppsRepository {
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'apps.json', true);
  }

  protected placeOf(r: App): string | undefined {
    return r.global ? undefined : r.floorId;
  }
}
