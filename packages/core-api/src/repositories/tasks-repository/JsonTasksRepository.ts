import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Task } from '../../domain/models/Task';
import { JsonFileRepository } from '../json-file-repository/JsonFileRepository';
import type { TasksRepository } from './TasksRepository';

/** The tasks, without their transcripts. */
@Injectable()
export class JsonTasksRepository extends JsonFileRepository<Task> implements TasksRepository {
  constructor(folder: OfficeDataFolder) {
    super(folder.path('tasks.json'));
  }
}
