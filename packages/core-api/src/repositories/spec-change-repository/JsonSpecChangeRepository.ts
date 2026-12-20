import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { SpecChange } from '../../domain/models/SpecChange';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { SpecChangeRepository } from './SpecChangeRepository';

/** The intended changes to the floors' specs, one file per floor and none for the office. */
@Injectable()
export class JsonSpecChangeRepository
  extends FloorSplitRepository<SpecChange>
  implements SpecChangeRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'spec-changes.json', false);
  }

  protected placeOf(r: SpecChange): string | undefined {
    return r.floorId;
  }
}
