import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { NotebookEntry } from '../../domain/models/NotebookEntry';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles } from '../floor-split-repository/FloorDataFiles';
import { FloorSplitRepository } from '../floor-split-repository/FloorSplitRepository';
import type { NotebookRepository } from './NotebookRepository';

/** The floors' notebook entries. */
@Injectable()
export class JsonNotebookRepository
  extends FloorSplitRepository<NotebookEntry>
  implements NotebookRepository
{
  constructor(folder: OfficeDataFolder, files: FloorDataFiles) {
    super(folder, files, 'notebook.json', false);
  }

  protected placeOf(r: NotebookEntry): string | undefined {
    return r.floorId;
  }
}
