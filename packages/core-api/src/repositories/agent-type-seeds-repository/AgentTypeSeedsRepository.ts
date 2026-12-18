import { type Identified, Repository } from '../../domain/ports/Repository';

/** The built-in agent types the office already seeded. */
export abstract class AgentTypeSeedsRepository extends Repository<Identified> {}
