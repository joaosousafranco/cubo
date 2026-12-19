import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Identified } from '../../domain/ports/Repository';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { AgentTypeSeedsRepository } from './AgentTypeSeedsRepository';

/** The built-in agent types the office already seeded. */
@Injectable()
export class JsonAgentTypeSeedsRepository
  extends JsonFileRepository<Identified>
  implements AgentTypeSeedsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('agent-type-seeds.json'));
  }
}
