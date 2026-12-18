import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { StaffMember } from '../../domain/models/StaffMember';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { StaffRepository } from './StaffRepository';

/** The people hired on the floors. */
@Injectable()
export class JsonStaffRepository
  extends JsonFileRepository<StaffMember>
  implements StaffRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.path('staff.json'));
  }
}
