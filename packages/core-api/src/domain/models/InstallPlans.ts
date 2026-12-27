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
  /** Where winget installs: for the user (the default), or for the machine, which leaves the scope to Windows. Other managers ignore it. */
  readonly scope?: 'user' | 'machine';
};

/** What `pkexec` is given before apt's arguments: no prompt on a terminal, and `apt-get` by its full path. */
export const APT_PKEXEC_ARGS = ['--disable-internal-agent', '/usr/bin/apt-get'] as const;

/**
 * What apt is always told: upgrade nothing that is there already, remove nothing, and on a changed configuration file take the package's default or else keep
 * the person's, so it never stops to ask.
 */
const APT_FLAGS = [
  '--yes',
  '--no-install-recommends',
  '--no-remove',
  '--no-upgrade',
  '-o',
  'Dpkg::Options::=--force-confdef',
  '-o',
  'Dpkg::Options::=--force-confold',
] as const;

/** The one tap an install is named from, so a tap with a formula of the same name cannot take its place. */
const BREW_TAP = 'homebrew/core';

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
    const argv = this.argvOf(request.method, id, version, request.scope ?? 'user');
    return Ok({
      method: request.method,
      program,
      argv,
      packageId: id,
      version,
      display: this.display([program, ...argv]),
    });
  }

  /** Whether a plan is exactly what `build` makes for its method, package, version and scope. */
  matches(plan: InstallPlan, scope?: 'user' | 'machine'): boolean {
    const [built] = this.build({
      method: plan.method,
      packageId: plan.packageId,
      version: plan.version,
      ...(scope ? { scope } : {}),
    });
    return (
      built !== undefined &&
      built.program === plan.program &&
      built.display === plan.display &&
      built.argv.length === plan.argv.length &&
      built.argv.every((part, index) => part === plan.argv[index])
    );
  }

  /** The parts as one line to read or copy, each quoted for a POSIX shell unless it is only plain characters. */
  display(parts: readonly string[]): string {
    return parts
      .map((part) => (PLAIN.test(part) ? part : `'${part.replaceAll("'", `'\\''`)}'`))
      .join(' ');
  }

  /** An apt plan as the office runs it through the system's dialog, shown as it runs. */
  elevated(plan: InstallPlan): string {
    return this.display(['/usr/bin/pkexec', ...APT_PKEXEC_ARGS, ...plan.argv]);
  }

  private argvOf(
    method: PackageManager,
    id: string,
    version: string,
    scope: 'user' | 'machine',
  ): readonly string[] {
    switch (method) {
      case 'brew':
        return ['install', '--formula', `${BREW_TAP}/${id}`];
      case 'apt':
        return ['install', ...APT_FLAGS, `${id}=${version}`];
      case 'winget':
        return [
          'install',
          '--id',
          id,
          '--exact',
          '--source',
          'winget',
          ...(scope === 'user' ? ['--scope', 'user'] : []),
          '--version',
          version,
          '--no-upgrade',
          '--accept-package-agreements',
          '--accept-source-agreements',
          '--disable-interactivity',
        ];
    }
  }
}
