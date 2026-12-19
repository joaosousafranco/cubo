import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Design } from '../../domain/models/Design';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { DesignsRepository } from './DesignsRepository';

/** The mock-ups and decks. */
@Injectable()
export class JsonDesignsRepository
  extends FloorSplitRepository<Design>
  implements DesignsRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'designs.json', false);
  }

  protected placeOf(r: Design): string | undefined {
    return r.floorId;
  }
}
