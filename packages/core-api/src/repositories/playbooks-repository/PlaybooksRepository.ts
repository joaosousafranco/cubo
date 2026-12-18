import type { Playbook } from '../../domain/models/Playbook';
import { Repository } from '../../domain/ports/Repository';

/** The playbooks. */
export abstract class PlaybooksRepository extends Repository<Playbook> {}
