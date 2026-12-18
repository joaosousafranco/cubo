import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { FloorChat } from '../../domain/models/FloorChat';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { FloorChatsRepository } from './FloorChatsRepository';

/** The read-only chats about a floor. */
@Injectable()
export class JsonFloorChatsRepository
  extends JsonFileRepository<FloorChat>
  implements FloorChatsRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.path('floor-chats.json'));
  }
}
