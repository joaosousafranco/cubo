import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Rule } from '../../domain/models/Rule';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { RulesRepository } from './RulesRepository';

/** The rules tasks work by. */
@Injectable()
export class JsonRulesRepository extends JsonFileRepository<Rule> implements RulesRepository {
  constructor(folder: OfficeDataFolder) {
    super(folder.path('rules.json'));
  }
}
