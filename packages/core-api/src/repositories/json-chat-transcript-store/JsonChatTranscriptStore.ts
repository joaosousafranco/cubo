import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StoredIds } from '../../domain/models/StoredIds';
import type { ChatTranscriptStore } from '../../domain/ports/ChatTranscriptStore';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { JsonTranscriptStore } from '../json-transcript-store/JsonTranscriptStore';

/** Each floor chat's transcript, in `chat-transcripts` on its floor. */
@Injectable()
export class JsonChatTranscriptStore extends JsonTranscriptStore implements ChatTranscriptStore {
  constructor(
    private readonly folder: OfficeDataFolder,
    floorFiles: FloorDataFiles,
    ids: StoredIds,
  ) {
    super(floorFiles, ids);
  }

  protected pathOf(floorId: string, id: string): string {
    return this.folder.floorPath(floorId, 'chat-transcripts', `${id}.json`);
  }
}
