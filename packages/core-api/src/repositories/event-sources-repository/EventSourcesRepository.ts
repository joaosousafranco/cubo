import type { EventSource } from '../../domain/models/EventSource';
import { Repository } from '../../domain/ports/Repository';

/** The event sources: where programs on this computer may post events for the office (no secret). */
export abstract class EventSourcesRepository extends Repository<EventSource> {}
