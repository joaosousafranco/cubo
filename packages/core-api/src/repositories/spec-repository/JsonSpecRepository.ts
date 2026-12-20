import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { SpecCapability } from '../../domain/models/SpecCapability';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { SpecRepository } from './SpecRepository';

/** The floors' spec capabilities, one file per floor. */
@Injectable()
export class JsonSpecRepository
  extends FloorSplitRepository<SpecCapability>
  implements SpecRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'spec.json', false);
  }

  protected placeOf(r: SpecCapability): string | undefined {
    return r.floorId;
  }
}
