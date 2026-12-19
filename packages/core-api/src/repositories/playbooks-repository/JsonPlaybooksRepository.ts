import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Playbook } from '../../domain/models/Playbook';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { PlaybooksRepository } from './PlaybooksRepository';

/** The playbooks. */
@Injectable()
export class JsonPlaybooksRepository
  extends JsonFileRepository<Playbook>
  implements PlaybooksRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('playbooks.json'));
  }
}
