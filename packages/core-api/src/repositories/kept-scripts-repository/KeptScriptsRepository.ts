import type { KeptScript } from '../../domain/models/KeptScript';
import { Repository } from '../../domain/ports/Repository';

/** The kept scripts and the proposals of them. */
export abstract class KeptScriptsRepository extends Repository<KeptScript> {}
