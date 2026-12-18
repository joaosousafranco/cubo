import type { Task } from '../../domain/models/Task';
import { Repository } from '../../domain/ports/Repository';

/** The tasks, without their transcripts. */
export abstract class TasksRepository extends Repository<Task> {}
