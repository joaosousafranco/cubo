import type { Harness } from '../../domain/models/Harness';
import { Repository } from '../../domain/ports/Repository';

/** The ACP harnesses agents run on. */
export abstract class HarnessesRepository extends Repository<Harness> {}
