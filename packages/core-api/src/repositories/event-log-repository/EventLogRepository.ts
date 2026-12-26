import type { EventLog } from '../../domain/models/EventSource';
import { Repository } from '../../domain/ports/Repository';

/** What the office keeps of each source's events: the ids seen in the last 24 hours as digests, the history, and what waited for a round. */
export abstract class EventLogRepository extends Repository<EventLog> {}
