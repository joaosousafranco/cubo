import { Repository } from '../../domain/ports/Repository';
import type { ActingRecord } from '../../domain/services/acting-log/ActingLog';

/** What people did on the user's behalf. */
export abstract class ActingRecordsRepository extends Repository<ActingRecord> {}
