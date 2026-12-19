import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Identified } from '../../domain/ports/Repository';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { SkillSeedsRepository } from './SkillSeedsRepository';

/** The built-in skills the office already seeded. */
@Injectable()
export class JsonSkillSeedsRepository
  extends JsonFileRepository<Identified>
  implements SkillSeedsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('skill-seeds.json'));
  }
}
