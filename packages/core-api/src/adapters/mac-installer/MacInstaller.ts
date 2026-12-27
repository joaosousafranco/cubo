import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { InstallFailure } from '../../domain/models/InstallFailure';
import type { InstallPlan } from '../../domain/models/InstallPlan';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { InstallPlans } from '../../domain/models/InstallPlans';
import type { PackageRequest } from '../../domain/models/PackageRequest';
import type { ResolvedInstall } from '../../domain/models/ResolvedInstall';
import { ResolveFailure } from '../../domain/models/ResolveFailure';
import type { Installer } from '../../domain/ports/Installer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type InstallDone,
  PackageInstalls,
} from '../../domain/services/package-installs/PackageInstalls';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PackageProbes } from '../../domain/services/package-probes/PackageProbes';

/** The only tap the office plans an install from. */
export const CORE_TAP = 'homebrew/core';

const BrewInfo = z.object({
  formulae: z.array(
    z.object({
      name: z.string(),
      tap: z.string(),
      desc: z.string().nullish(),
      homepage: z.string().nullish(),
      versions: z.object({ stable: z.string().nullish() }),
    }),
  ),
});

/** Plans an install through Homebrew, from its core tap only. Homebrew installs for the user alone and asks for no rights. */
@Injectable()
export class MacInstaller implements Installer {
  constructor(
    private readonly probes: PackageProbes,
    private readonly plans: InstallPlans,
    private readonly installs: PackageInstalls,
  ) {}

  /** Homebrew installs whatever is current, so the version may move on since the plan; the tap and the name may not. */
  async install(approved: ResolvedInstall): Promise<Result<InstallDone, InstallFailure>> {
    const { plan, elevation } = approved;
    if (plan.method !== 'brew' || elevation === 'you-run-it') {
      return Fail(new InstallFailure('you-run-it'));
    }
    if (!this.plans.matches(plan)) return Fail(new InstallFailure('plan-changed'));
    const [output, askFailure] = await this.info(plan.packageId);
    if (askFailure) return Fail(new InstallFailure('unchecked'));
    if (output.code !== 0) {
      return Fail(
        new InstallFailure(this.isNoFormula(output.stderr) ? 'source-changed' : 'unchecked'),
      );
    }
    const formula = this.formulaOf(output.stdout);
    if (!formula) return Fail(new InstallFailure('unchecked'));
    if (formula.name !== plan.packageId || formula.tap !== CORE_TAP) {
      return Fail(new InstallFailure('source-changed'));
    }
    return this.installs.run({ program: plan.program, args: plan.argv, canStop: true });
  }

  async installedVersion(plan: InstallPlan): Promise<Result<string | undefined, InstallFailure>> {
    const [output] = await this.probes.ask('brew', ['list', '--versions', plan.packageId]);
    // 1 with nothing to say is brew's answer for a formula that is not installed; a broken brew also exits 1, and says why.
    if (output?.code === 1 && output.stderr.trim() === '') return Ok(undefined);
    // `jq 1.6 1.7.1`: the name, then every version that is installed, in the order of their names, not of their numbers.
    const words = output?.code === 0 ? output.stdout.trim().split(/\s+/).slice(1) : [];
    const installed = words.flatMap((word) => this.probes.version(word) ?? []);
    const version = installed.includes(plan.version)
      ? plan.version
      : installed.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
    return version ? Ok(version) : Fail(new InstallFailure('unchecked'));
  }

  private info(id: string) {
    return this.probes.ask('brew', ['info', '--json=v2', '--formula', id]);
  }

  private isNoFormula(stderr: string): boolean {
    return /No available formula|No formulae found/i.test(stderr);
  }

  async resolve(request: PackageRequest): Promise<Result<ResolvedInstall, ResolveFailure>> {
    const [id, idFailure] = this.probes.idFor('brew', request);
    if (idFailure) return Fail(idFailure);
    const [output, askFailure] = await this.info(id);
    if (askFailure) return Fail(askFailure);
    if (output.code !== 0) {
      return Fail(
        this.isNoFormula(output.stderr)
          ? await this.probes.notFound('brew', request, id, {
              program: 'brew',
              args: ['search', '--formula', id],
            })
          : new ResolveFailure('probe-failed', 'Could not ask brew about the package.'),
      );
    }
    const formula = this.formulaOf(output.stdout);
    if (!formula)
      return Fail(
        new ResolveFailure('probe-failed', 'brew gave an answer the office cannot read.'),
      );
    if (formula.name !== id || formula.tap !== CORE_TAP) {
      return Fail(
        new ResolveFailure(
          'untrusted-source',
          `${id} does not come from ${CORE_TAP} as itself (brew says ${formula.name} from ${formula.tap}).`,
        ),
      );
    }
    const version = formula.versions.stable;
    if (!version)
      return Fail(new ResolveFailure('probe-failed', `brew has no stable version of ${id}.`));
    const [plan, planFailure] = this.plans.build({ method: 'brew', packageId: id, version });
    if (planFailure) return Fail(new ResolveFailure('invalid', planFailure.message));
    return Ok({
      plan,
      source: CORE_TAP,
      publisherVerified: false,
      scope: 'user',
      elevation: 'none',
      command: plan.display,
      known: request.known !== undefined,
      managerSays: this.probes.says({
        homepage: formula.homepage,
        description: formula.desc,
        tap: formula.tap,
      }),
    });
  }

  /** The one formula brew described, or nothing when its answer is not the one a single exact id gives. */
  private formulaOf(stdout: string) {
    try {
      const parsed = BrewInfo.safeParse(JSON.parse(stdout));
      return parsed.success && parsed.data.formulae.length === 1
        ? parsed.data.formulae[0]
        : undefined;
    } catch {
      return undefined;
    }
  }
}
