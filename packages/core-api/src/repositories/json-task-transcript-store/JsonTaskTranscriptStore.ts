import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { TaskTranscriptStore } from '../../domain/ports/TaskTranscriptStore';
import { JsonTranscriptStore } from '../json-transcript-store/JsonTranscriptStore';

/** Each task's transcript, in `transcripts`. */
@Injectable()
export class JsonTaskTranscriptStore extends JsonTranscriptStore implements TaskTranscriptStore {
  constructor(folder: OfficeDataFolder) {
    super(folder.path('transcripts'));
  }
}
