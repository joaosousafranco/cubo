import type { Floor } from '../../domain/models/Floor';
import { Repository } from '../../domain/ports/Repository';

/** The floors of the office. */
export abstract class FloorsRepository extends Repository<Floor> {}
