import type { EventSourceSecret } from '../../domain/models/EventSource';
import { Repository } from '../../domain/ports/Repository';

/** The digests of the event sources' secrets, apart from the sources: never a secret itself. */
export abstract class EventSourceSecretsRepository extends Repository<EventSourceSecret> {}
