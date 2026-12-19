import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Identified } from '../../domain/ports/Repository';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { PlaybookSeedsRepository } from './PlaybookSeedsRepository';

/** The built-in playbooks the office already seeded. */
@Injectable()
export class JsonPlaybookSeedsRepository
  extends JsonFileRepository<Identified>
  implements PlaybookSeedsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('playbook-seeds.json'));
  }
}
