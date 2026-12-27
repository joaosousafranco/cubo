import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { InstallFailure } from '../models/InstallFailure';
import type { InstallPlan } from '../models/InstallPlan';
import type { PackageRequest } from '../models/PackageRequest';
import type { ResolvedInstall } from '../models/ResolvedInstall';
import type { ResolveFailure } from '../models/ResolveFailure';
import type { InstallDone } from '../services/package-installs/PackageInstalls';

/**
 * Finds the best way to install a tool on this system, its package manager first, and runs a plan the person approved.
 * Resolving and reading only ask the manager, with read-only queries by exact id.
 */
export abstract class Installer {
  abstract resolve(request: PackageRequest): Promise<Result<ResolvedInstall, ResolveFailure>>;

  /**
   * Runs the plan's own arguments, after asking again, just before, that the package still comes from where the plan
   * said. A plan the person runs is never run. Call it only for a plan a person approved.
   */
  abstract install(approved: ResolvedInstall): Promise<Result<InstallDone, InstallFailure>>;

  /**
   * The version the manager records as installed, or nothing when it records none. A manager that cannot be asked, or
   * gives an answer that cannot be read, is a failure, never "not installed".
   */
  abstract installedVersion(plan: InstallPlan): Promise<Result<string | undefined, InstallFailure>>;
}
