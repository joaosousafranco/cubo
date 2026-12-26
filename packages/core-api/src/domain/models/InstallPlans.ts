import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { InstallPlan } from './InstallPlan';
import type { InvalidToolFailure } from './InvalidToolFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PackageIds } from './PackageIds';
import type { PackageManager } from './ToolCatalogue';

/** What a plan is built from: a manager, the package id its own index has and the version resolved for it. */
export type PlanRequest = {
  readonly method: PackageManager;
  readonly packageId: string;
  readonly version: string;
};

const PROGRAMS: Readonly<Record<PackageManager, string>> = {
  brew: 'brew',
  apt: 'apt-get',
  winget: 'winget',
};

const PLAIN = /^[A-Za-z0-9_@%+=:,./~-]+$/;

/** Builds the argument list of an install. Nothing an agent wrote as free text (`why`, `instead`, `evidence`) can reach it. */
@Injectable()
export class InstallPlans {
  constructor(private readonly packageIds: PackageIds) {}

  build(request: PlanRequest): Result<InstallPlan, InvalidToolFailure> {
    const [id, idFailure] = this.packageIds.check(request.method, request.packageId);
    if (idFailure) return Fail(idFailure);
    const [version, versionFailure] = this.packageIds.checkVersion(request.version);
    if (versionFailure) return Fail(versionFailure);
    const program = PROGRAMS[request.method];
    const argv = this.argvOf(request.method, id, version);
    return Ok({
      method: request.method,
      program,
      argv,
      packageId: id,
      version,
      display: this.display([program, ...argv]),
    });
  }

  /** The parts as one line to read or copy, each quoted for a POSIX shell unless it is only plain characters. */
  display(parts: readonly string[]): string {
    return parts
      .map((part) => (PLAIN.test(part) ? part : `'${part.replaceAll("'", `'\\''`)}'`))
      .join(' ');
  }

  private argvOf(method: PackageManager, id: string, version: string): readonly string[] {
    switch (method) {
      case 'brew':
        return ['install', '--formula', id];
      case 'apt':
        return ['install', '--yes', '--no-install-recommends', `${id}=${version}`];
      case 'winget':
        return [
          'install',
          '--id',
          id,
          '--exact',
          '--source',
          'winget',
          '--scope',
          'user',
          '--version',
          version,
          '--accept-package-agreements',
          '--accept-source-agreements',
          '--disable-interactivity',
        ];
    }
  }
}
