import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { MaterializedSet } from '../../domain/models/MaterializedSet';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { MaterializedSetsRepository } from './MaterializedSetsRepository';

/** What the office wrote into each harness's folders. */
@Injectable()
export class JsonMaterializedSetsRepository
  extends JsonFileRepository<MaterializedSet>
  implements MaterializedSetsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.path('materialized.json'));
  }
}
