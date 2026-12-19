import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { MaterializedSet } from '../../domain/models/MaterializedSet';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { MaterializedSetsRepository } from './MaterializedSetsRepository';

/** What the office wrote into each harness's folders. */
@Injectable()
export class JsonMaterializedSetsRepository
  extends FloorSplitRepository<MaterializedSet>
  implements MaterializedSetsRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'materialized.json', false);
  }

  protected placeOf(r: MaterializedSet): string | undefined {
    return r.id.split(':')[0];
  }
}
