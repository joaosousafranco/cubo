import type { MaterializedSet } from '../../domain/models/MaterializedSet';
import { Repository } from '../../domain/ports/Repository';

/** What the office wrote into each harness's folders. */
export abstract class MaterializedSetsRepository extends Repository<MaterializedSet> {}
