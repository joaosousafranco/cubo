import type { SpecCapability } from '../../domain/models/SpecCapability';
import { Repository } from '../../domain/ports/Repository';

/** The floors' spec capabilities. */
export abstract class SpecRepository extends Repository<SpecCapability> {}
