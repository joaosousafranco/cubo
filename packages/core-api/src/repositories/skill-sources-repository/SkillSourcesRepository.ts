import type { SkillSource } from '../../domain/models/SkillSource';
import { Repository } from '../../domain/ports/Repository';

/** The places skills are synced from. */
export abstract class SkillSourcesRepository extends Repository<SkillSource> {}
