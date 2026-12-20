import type { SpecChange } from '../../domain/models/SpecChange';
import { Repository } from '../../domain/ports/Repository';

/** The top-level tasks' intended changes to their floor's spec, by the task's id. */
export abstract class SpecChangeRepository extends Repository<SpecChange> {}
