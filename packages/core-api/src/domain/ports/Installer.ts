import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { PackageRequest } from '../models/PackageRequest';
import type { ResolvedInstall } from '../models/ResolvedInstall';
import type { ResolveFailure } from '../models/ResolveFailure';

/**
 * Finds the best way to install a tool on this system: its package manager first. Resolving only asks the manager, with
 * read-only queries by exact id; it installs nothing. (Installing, and reading what got installed, are a later slice.)
 */
export abstract class Installer {
  abstract resolve(request: PackageRequest): Promise<Result<ResolvedInstall, ResolveFailure>>;
}
