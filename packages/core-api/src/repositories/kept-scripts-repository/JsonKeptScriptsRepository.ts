import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { KeptScript } from '../../domain/models/KeptScript';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { KeptScriptsRepository } from './KeptScriptsRepository';

/** The kept scripts and the proposals of them; their files are kept apart, by floor. */
@Injectable()
export class JsonKeptScriptsRepository
  extends FloorSplitRepository<KeptScript>
  implements KeptScriptsRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'scripts.json', true);
  }

  protected placeOf(r: KeptScript): string | undefined {
    return r.scope === 'global' ? undefined : r.floorId;
  }
}
