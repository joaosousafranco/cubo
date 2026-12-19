import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { StaffMember } from '../../domain/models/StaffMember';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { StaffRepository } from './StaffRepository';

/** The people hired on the floors. */
@Injectable()
export class JsonStaffRepository
  extends FloorSplitRepository<StaffMember>
  implements StaffRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'staff.json', false);
  }

  protected placeOf(r: StaffMember): string | undefined {
    return r.floorId;
  }
}
