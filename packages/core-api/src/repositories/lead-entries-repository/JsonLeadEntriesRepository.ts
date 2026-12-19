import type { LeadEntry } from '@cubo/contract/kernel/Lead';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { LeadEntriesRepository } from './LeadEntriesRepository';

/** The floor leads' desk entries. */
@Injectable()
export class JsonLeadEntriesRepository
  extends FloorSplitRepository<LeadEntry>
  implements LeadEntriesRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'lead.json', false);
  }

  protected placeOf(r: LeadEntry): string | undefined {
    return r.floorId;
  }
}
