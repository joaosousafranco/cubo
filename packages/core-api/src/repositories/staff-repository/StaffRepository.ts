import type { StaffMember } from '../../domain/models/StaffMember';
import { Repository } from '../../domain/ports/Repository';

/** The people hired on the floors. */
export abstract class StaffRepository extends Repository<StaffMember> {}
