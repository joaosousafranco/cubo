import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { ActingRecord } from '../../domain/services/acting-log/ActingLog';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { ActingRecordsRepository } from './ActingRecordsRepository';

/** What people did on the user's behalf. */
@Injectable()
export class JsonActingRecordsRepository
  extends FloorSplitRepository<ActingRecord>
  implements ActingRecordsRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'acting.json', false);
  }

  protected placeOf(r: ActingRecord): string | undefined {
    return r.floorId;
  }
}
