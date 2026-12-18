import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { ChatTranscriptStore } from '../../domain/ports/ChatTranscriptStore';
import { JsonTranscriptStore } from '../json-transcript-store/JsonTranscriptStore';

/** Each floor chat's transcript, in `chat-transcripts`. */
@Injectable()
export class JsonChatTranscriptStore extends JsonTranscriptStore implements ChatTranscriptStore {
  constructor(folder: OfficeDataFolder) {
    super(folder.path('chat-transcripts'));
  }
}
