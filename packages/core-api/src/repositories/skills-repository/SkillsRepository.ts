import type { Skill } from '../../domain/models/Skill';
import { Repository } from '../../domain/ports/Repository';

/** The office's skills. */
export abstract class SkillsRepository extends Repository<Skill> {}
