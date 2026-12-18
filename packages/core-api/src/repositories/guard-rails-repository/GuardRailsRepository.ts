import { Repository } from '../../domain/ports/Repository';
import type { LegacyRail } from '../../domain/services/rules-service/RulesService';

/** Guard rails kept before rules replaced them, read once to import them. */
export abstract class GuardRailsRepository extends Repository<LegacyRail> {}
