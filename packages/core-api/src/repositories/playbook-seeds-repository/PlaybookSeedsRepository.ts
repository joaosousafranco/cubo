import { type Identified, Repository } from '../../domain/ports/Repository';

/** The built-in playbooks the office already seeded. */
export abstract class PlaybookSeedsRepository extends Repository<Identified> {}
