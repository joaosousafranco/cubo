import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { SkillSource } from '../../domain/models/SkillSource';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { SkillSourcesRepository } from './SkillSourcesRepository';

/** The places skills are synced from. */
@Injectable()
export class JsonSkillSourcesRepository
  extends JsonFileRepository<SkillSource>
  implements SkillSourcesRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('skill-sources.json'));
  }
}
