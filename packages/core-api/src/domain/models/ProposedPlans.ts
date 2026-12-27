import { createHmac, timingSafeEqual } from 'node:crypto';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ProposalKey } from '../ports/ProposalKey';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { InstallPlans } from './InstallPlans';
import { InvalidToolFailure } from './InvalidToolFailure';
import type { ResolvedInstall } from './ResolvedInstall';
import type { StorageFailure } from './StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PACKAGE_MANAGERS, type PackageManager, ToolCatalogue } from './ToolCatalogue';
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

/** What a plan belongs to: the floor, the tool and the package ids named for it. The digest covers these too. */
export type PlanBinding = {
  readonly floorId: string;
  readonly tool: string;
  readonly ids: Readonly<Partial<Record<PackageManager, string>>>;
};

/**
 * The only maker of the plan a proposal carries. A plan the installer found is built again here with `InstallPlans`, and
 * only one that comes out the same is sealed; a plan read back from disk goes through the same check. So an install the
 * office stores or would run is one `InstallPlans` built from checked ids, never one a file or a bug wrote.
 */
@Injectable()
export class ProposedPlans {
  constructor(
    private readonly plans: InstallPlans,
    private readonly catalogue: ToolCatalogue,
    private readonly key: ProposalKey,
  ) {}

  /** The resolved install, sealed with its digest, or why it cannot be. */
  seal(
    resolved: ResolvedInstall,
    looksLike: readonly string[],
    binding: PlanBinding,
  ): Result<ProposedInstall, InvalidToolFailure | StorageFailure> {
    const unsealed = {
      ...resolved,
      pinned: resolved.plan.method !== 'brew',
      looksLike: [...looksLike],
    };
    if (!this.builtBy(unsealed) || !this.boundTo(unsealed, binding)) {
      return Fail(new InvalidToolFailure('The install is not one the office builds.', 'packageId'));
    }
    const [digest, failure] = this.digestOf(unsealed, binding);
    if (failure) return Fail(failure);
    return Ok({ ...unsealed, digest });
  }

  /**
   * A plan read back from storage, when it is shaped as one, is what `InstallPlans` builds, is for the package its proposal
   * names, and has the office's own keyed digest over it, the trust signals the card shows and the proposal's floor, tool and
   * ids: a plan moved to another proposal, or a digest anyone could compute without the key, is dropped.
   */
  read(stored: unknown, binding: PlanBinding): ProposedInstall | undefined {
    const parsed = Stored.safeParse(stored);
    if (!parsed.success) return undefined;
    // Zod leaves out what a stored value does not have, which is what the spread of the checked value needs.
    const { digest, ...rest } = this.complete(parsed.data);
    if (!this.builtBy(rest) || !this.boundTo(rest, binding)) return undefined;
    const [computed, failure] = this.digestOf(rest, binding);
    if (failure || !this.sameDigest(computed, digest)) return undefined;
    return { ...rest, digest };
  }

  /**
   * Whether `shown` is the digest of this stored plan as it is now: the digest is computed again with the office's key over
   * the plan and its proposal's floor, tool and ids, so neither an edited plan nor a replaced digest passes.
   */
  check(
    plan: ProposedInstall,
    binding: PlanBinding,
    shown: string,
  ): Result<void, InvalidToolFailure | StorageFailure> {
    const { digest: _stored, ...install } = plan;
    const [computed, failure] = this.digestOf(install, binding);
    if (failure) return Fail(failure);
    if (!this.sameDigest(computed, shown)) {
      return Fail(new InvalidToolFailure('The digest is not the plan’s.', 'digest'));
    }
    return Ok(undefined);
  }

  private complete(data: z.output<typeof Stored>): ProposedInstall {
    const { publisher, managerSays, ...rest } = data;
    const says = Object.fromEntries(
      Object.entries(managerSays).filter(([, value]) => value !== undefined),
    );
    return { ...rest, ...(publisher === undefined ? {} : { publisher }), managerSays: says };
  }

  /** Whether the plan installs the package its proposal asks for: the catalogue's id for a listed tool, else the id named, else the tool's name. */
  private boundTo(install: Omit<ProposedInstall, 'digest'>, binding: PlanBinding): boolean {
    const { method, packageId } = install.plan;
    const known = this.catalogue.find(binding.tool);
    const expected = known ? known.packages[method] : (binding.ids[method] ?? binding.tool);
    return packageId === expected;
  }

  private sameDigest(computed: string, stored: string): boolean {
    const a = Buffer.from(computed);
    const b = Buffer.from(stored);
    return a.length === b.length && timingSafeEqual(a, b);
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
    const shown = [
      built.display,
      `sudo ${built.display}`,
      ...(built.method === 'apt' ? [this.plans.elevated(built)] : []),
    ];
    return (
      built.program === plan.program &&
      built.display === plan.display &&
      built.argv.length === plan.argv.length &&
      built.argv.every((part, index) => part === plan.argv[index]) &&
      shown.includes(install.command) &&
      install.pinned === (plan.method !== 'brew')
    );
  }

  /** An HMAC-SHA256 with the office's own key over the whole install (so every trust signal on the card), and the binding. */
  private digestOf(
    install: Omit<ProposedInstall, 'digest'>,
    binding: PlanBinding,
  ): Result<string, StorageFailure> {
    const [key, failure] = this.key.key();
    if (failure) return Fail(failure);
    const { floorId, tool, ids } = binding;
    return Ok(
      createHmac('sha256', key)
        .update(JSON.stringify(this.canonical({ install, floorId, tool, ids })))
        .digest('hex'),
    );
  }

  /** The install with its keys in order, so the same plan always has the same digest, whatever order a file wrote them in. */
  private canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((item) => this.canonical(item));
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value)
          .filter(([, each]) => each !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : 1)) // by code unit, never by locale: the digest must not depend on it; keys of an object are unique
          .map(([key, each]) => [key, this.canonical(each)]),
      );
    }
    return value;
  }
}
