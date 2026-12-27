import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InstallFailure } from '../../domain/models/InstallFailure';
import type { PackageRequest } from '../../domain/models/PackageRequest';
import type { ResolvedInstall } from '../../domain/models/ResolvedInstall';
import { ResolveFailure } from '../../domain/models/ResolveFailure';
import type { Installer } from '../../domain/ports/Installer';
import type { InstallDone } from '../../domain/services/package-installs/PackageInstalls';

/** For a system with no package manager the office can use: it lists the package ids and builds no command. */
@Injectable()
export class NoInstaller implements Installer {
  async install(): Promise<Result<InstallDone, InstallFailure>> {
    return Fail(new InstallFailure('you-run-it'));
  }

  async installedVersion(): Promise<Result<string | undefined, InstallFailure>> {
    return Ok(undefined);
  }

  async resolve(request: PackageRequest): Promise<Result<ResolvedInstall, ResolveFailure>> {
    return Fail(
      new ResolveFailure(
        'unsupported-system',
        'Cubo cannot install tools on this system yet. The package ids are listed, to install in your own way.',
        [],
        { ...request.known?.packages, ...request.ids },
      ),
    );
  }
}
