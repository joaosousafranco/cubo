import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { InstallFailure } from '../src/domain/models/InstallFailure';
import type { InstallPlans } from '../src/domain/models/InstallPlans';
import type { PackageRequest } from '../src/domain/models/PackageRequest';
import type { ResolvedInstall } from '../src/domain/models/ResolvedInstall';
import { ResolveFailure } from '../src/domain/models/ResolveFailure';
import { Installer } from '../src/domain/ports/Installer';
import type { InstallDone } from '../src/domain/services/package-installs/PackageInstalls';

/**
 * An Installer for the tests of the proposals: it plans a Homebrew install of the package a request names (the catalogue's
 * own, or the one the agent named, or the tool's name) at version 1.7.1, unless a test gives an answer for a tool.
 */
export class FakeInstaller extends Installer {
  readonly requests: PackageRequest[] = [];
  /** What each tool resolves to, when it is not the default; a failure refuses it. */
  readonly answers = new Map<string, ResolveFailure | Partial<ResolvedInstall>>();

  /** What was run, in order. */
  readonly installed: ResolvedInstall[] = [];
  /** How the next runs end. */
  result: Result<InstallDone, InstallFailure> = Ok(true);
  /** What the manager records as installed. */
  record: Result<string | undefined, InstallFailure> = Ok('1.7.1');

  constructor(private readonly plans: InstallPlans) {
    super();
  }

  async install(approved: ResolvedInstall): Promise<Result<InstallDone, InstallFailure>> {
    this.installed.push(approved);
    return this.result;
  }

  async installedVersion(): Promise<Result<string | undefined, InstallFailure>> {
    return this.record;
  }

  async resolve(request: PackageRequest): Promise<Result<ResolvedInstall, ResolveFailure>> {
    this.requests.push(request);
    const answer = this.answers.get(request.tool);
    if (answer instanceof ResolveFailure) return Fail(answer);
    const id = request.known?.packages.brew ?? request.ids.brew ?? request.tool;
    const [plan] = this.plans.build({ method: 'brew', packageId: id, version: '1.7.1' });
    if (!plan) return Fail(new ResolveFailure('invalid', 'Not an id.'));
    return Ok({
      plan,
      source: 'homebrew/core',
      publisherVerified: false,
      scope: 'user',
      elevation: 'none',
      command: plan.display,
      known: request.known !== undefined,
      managerSays: {},
      ...answer,
    });
  }
}
