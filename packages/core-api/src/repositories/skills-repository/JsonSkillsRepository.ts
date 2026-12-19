import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Skill } from '../../domain/models/Skill';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { SkillsRepository } from './SkillsRepository';

/** The office's skills. */
@Injectable()
export class JsonSkillsRepository extends JsonFileRepository<Skill> implements SkillsRepository {
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('skills.json'));
  }
}
