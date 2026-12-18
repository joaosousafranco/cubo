import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { NotebookEntry } from '../../domain/models/NotebookEntry';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { NotebookRepository } from './NotebookRepository';

/** The floors' notebook entries. */
@Injectable()
export class JsonNotebookRepository
  extends JsonFileRepository<NotebookEntry>
  implements NotebookRepository
{
  constructor(folder: OfficeDataFolder) {
    super(folder.path('notebook.json'));
  }
}
