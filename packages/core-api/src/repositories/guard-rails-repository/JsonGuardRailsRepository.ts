import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { LegacyRail } from '../../domain/services/rules-service/RulesService';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { GuardRailsRepository } from './GuardRailsRepository';

/** Guard rails kept before rules replaced them, read once to import them. */
@Injectable()
export class JsonGuardRailsRepository
  extends JsonFileRepository<LegacyRail>
  implements GuardRailsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('guard-rails.json'));
  }
}
