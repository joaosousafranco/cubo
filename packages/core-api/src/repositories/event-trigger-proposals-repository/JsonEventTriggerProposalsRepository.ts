import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { EventTriggerProposal } from '../../domain/models/EventTriggerProposal';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { EventTriggerProposalsRepository } from './EventTriggerProposalsRepository';

/** What agents proposed for automations, kept until the user decides: it survives a restart. */
@Injectable()
export class JsonEventTriggerProposalsRepository
  extends JsonFileRepository<EventTriggerProposal>
  implements EventTriggerProposalsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.globalPath('event-trigger-proposals.json'));
  }
}
