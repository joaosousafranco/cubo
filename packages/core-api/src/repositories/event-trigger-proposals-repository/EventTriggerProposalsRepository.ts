import type { EventTriggerProposal } from '../../domain/models/EventTriggerProposal';
import { Repository } from '../../domain/ports/Repository';

/** What agents proposed for automations, waiting for the user or decided. It holds no secret. */
export abstract class EventTriggerProposalsRepository extends Repository<EventTriggerProposal> {}
