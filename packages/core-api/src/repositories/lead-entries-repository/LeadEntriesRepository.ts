import type { LeadEntry } from '@cubo/contract/kernel/Lead';
import { Repository } from '../../domain/ports/Repository';

/** The floor leads' desk entries. */
export abstract class LeadEntriesRepository extends Repository<LeadEntry> {}
