import type { AgentType } from '../../domain/models/AgentType';
import { Repository } from '../../domain/ports/Repository';

/** The agent types people are hired as. */
export abstract class AgentTypesRepository extends Repository<AgentType> {}
