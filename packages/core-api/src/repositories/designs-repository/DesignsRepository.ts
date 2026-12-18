import type { Design } from '../../domain/models/Design';
import { Repository } from '../../domain/ports/Repository';

/** The mock-ups and decks. */
export abstract class DesignsRepository extends Repository<Design> {}
