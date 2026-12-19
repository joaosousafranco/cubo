import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Rule } from '../../domain/models/Rule';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { RulesRepository } from './RulesRepository';

/** The rules tasks work by. */
@Injectable()
export class JsonRulesRepository extends FloorSplitRepository<Rule> implements RulesRepository {
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'rules.json', true);
  }

  protected placeOf(r: Rule): string | undefined {
    return r.floorId;
  }
}
