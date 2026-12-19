import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { AgentType } from '../../domain/models/AgentType';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { AgentTypesRepository } from './AgentTypesRepository';

/** The agent types people are hired as. */
@Injectable()
export class JsonAgentTypesRepository
  extends JsonFileRepository<AgentType>
  implements AgentTypesRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('agent-types.json'));
  }
}
