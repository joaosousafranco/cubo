import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StoredIds } from '../../domain/models/StoredIds';
import type { TaskTranscriptStore } from '../../domain/ports/TaskTranscriptStore';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { JsonTranscriptStore } from '../json-transcript-store/JsonTranscriptStore';

/** Each task's transcript, in the task's folder on its floor. */
@Injectable()
export class JsonTaskTranscriptStore extends JsonTranscriptStore implements TaskTranscriptStore {
  constructor(
    private readonly folder: OfficeDataFolder,
    floorFiles: FloorDataFiles,
    ids: StoredIds,
  ) {
    super(floorFiles, ids);
  }

  protected pathOf(floorId: string, id: string): string {
    return this.folder.floorPath(floorId, 'tasks', id, 'transcript.json');
  }
}
