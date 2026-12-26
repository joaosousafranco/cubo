import { createHash } from 'node:crypto';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { InstallPlans } from './InstallPlans';
import { InvalidToolFailure } from './InvalidToolFailure';
import type { ResolvedInstall } from './ResolvedInstall';
import { PACKAGE_MANAGERS } from './ToolCatalogue';
import type { ProposedInstall } from './ToolProposal';

const Text = z.string().max(2000);

const Stored = z.object({
  plan: z.object({
    method: z.enum(PACKAGE_MANAGERS),
    program: Text,
    argv: z.array(Text).max(40),
    packageId: Text,
    version: Text,
    display: Text,
  }),
  source: Text,
  publisher: Text.optional(),
  publisherVerified: z.boolean(),
  scope: z.enum(['user', 'machine']),
  elevation: z.enum(['none', 'os-prompt', 'you-run-it']),
  command: Text,
  known: z.boolean(),
  managerSays: z.object({
    homepage: Text.optional(),
    description: Text.optional(),
    publisher: Text.optional(),
    origin: Text.optional(),
    tap: Text.optional(),
  }),
  digest: Text,
  pinned: z.boolean(),
  looksLike: z.array(Text).max(20),
});

/**
 * The only maker of the plan a proposal carries. A plan the installer found is built again here with `InstallPlans`, and
 * only one that comes out the same is sealed; a plan read back from disk goes through the same check. So an install the
 * office stores or would run is one `InstallPlans` built from checked ids, never one a file or a bug wrote.
 */
@Injectable()
export class ProposedPlans {
  constructor(private readonly plans: InstallPlans) {}

  /** The resolved install, sealed with its digest, or why it cannot be. */
  seal(
    resolved: ResolvedInstall,
    looksLike: readonly string[],
  ): Result<ProposedInstall, InvalidToolFailure> {
    const unsealed = {
      ...resolved,
      pinned: resolved.plan.method !== 'brew',
      looksLike: [...looksLike],
    };
    if (!this.builtBy(unsealed)) {
      return Fail(new InvalidToolFailure('The install is not one the office builds.', 'packageId'));
    }
    return Ok({ ...unsealed, digest: this.digestOf(unsealed) });
  }

  /** A plan read back from storage, when it is shaped as one, is what `InstallPlans` builds and has its own digest. */
  read(stored: unknown): ProposedInstall | undefined {
    const parsed = Stored.safeParse(stored);
    if (!parsed.success) return undefined;
    // Zod leaves out what a stored value does not have, which is what the spread of the checked value needs.
    const { digest, ...rest } = this.complete(parsed.data);
    if (!this.builtBy(rest) || this.digestOf(rest) !== digest) return undefined;
    return { ...rest, digest };
  }

  private complete(data: z.output<typeof Stored>): ProposedInstall {
    const { publisher, managerSays, ...rest } = data;
    const says = Object.fromEntries(
      Object.entries(managerSays).filter(([, value]) => value !== undefined),
    );
    return { ...rest, ...(publisher === undefined ? {} : { publisher }), managerSays: says };
  }

  /** Whether the plan, and the command shown for it, are what `InstallPlans` builds for the same method, id, version and scope. */
  private builtBy(install: Omit<ProposedInstall, 'digest'>): boolean {
    const { plan } = install;
    const [built, failure] = this.plans.build({
      method: plan.method,
      packageId: plan.packageId,
      version: plan.version,
      scope: install.scope,
    });
    if (failure) return false;
    const shown = [built.display, `sudo ${built.display}`, `pkexec ${built.display}`];
    return (
      built.program === plan.program &&
      built.display === plan.display &&
      built.argv.length === plan.argv.length &&
      built.argv.every((part, index) => part === plan.argv[index]) &&
      shown.includes(install.command) &&
      install.pinned === (plan.method !== 'brew')
    );
  }

  private digestOf(install: Omit<ProposedInstall, 'digest'>): string {
    return createHash('sha256')
      .update(JSON.stringify(this.canonical(install)))
      .digest('hex');
  }

  /** The install with its keys in order, so the same plan always has the same digest, whatever order a file wrote them in. */
  private canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((item) => this.canonical(item));
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value)
          .filter(([, each]) => each !== undefined)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, each]) => [key, this.canonical(each)]),
      );
    }
    return value;
  }
}
