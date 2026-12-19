import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { FloorChat } from '../../domain/models/FloorChat';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { FloorChatsRepository } from './FloorChatsRepository';

/** The read-only chats about a floor. */
@Injectable()
export class JsonFloorChatsRepository
  extends FloorSplitRepository<FloorChat>
  implements FloorChatsRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'chats.json', false);
  }

  protected placeOf(r: FloorChat): string | undefined {
    return r.floorId;
  }
}
