import { type Identified, Repository } from '../../domain/ports/Repository';

/** The built-in skills the office already seeded. */
export abstract class SkillSeedsRepository extends Repository<Identified> {}
