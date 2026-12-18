import type { Rule } from '../../domain/models/Rule';
import { Repository } from '../../domain/ports/Repository';

/** The rules tasks work by. */
export abstract class RulesRepository extends Repository<Rule> {}
