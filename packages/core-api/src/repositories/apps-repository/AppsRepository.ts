import type { App } from '../../domain/models/App';
import { Repository } from '../../domain/ports/Repository';

/** The floors' apps. */
export abstract class AppsRepository extends Repository<App> {}
