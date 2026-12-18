import type { NotebookEntry } from '../../domain/models/NotebookEntry';
import { Repository } from '../../domain/ports/Repository';

/** The floors' notebook entries. */
export abstract class NotebookRepository extends Repository<NotebookEntry> {}
