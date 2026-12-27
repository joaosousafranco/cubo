import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { InstallFailure } from '../../domain/models/InstallFailure';
import type { InstallPlan } from '../../domain/models/InstallPlan';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { InstallPlans } from '../../domain/models/InstallPlans';
import type { PackageRequest } from '../../domain/models/PackageRequest';
import type { InstallElevation, ResolvedInstall } from '../../domain/models/ResolvedInstall';
import { ResolveFailure } from '../../domain/models/ResolveFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolCatalogue } from '../../domain/models/ToolCatalogue';
import type { Installer } from '../../domain/ports/Installer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PackageInstalls } from '../../domain/services/package-installs/PackageInstalls';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PackageProbes } from '../../domain/services/package-probes/PackageProbes';

/** The only source the office plans a winget install from. */
export const WINGET_SOURCE = 'winget';

const QUIET = ['--accept-source-agreements', '--disable-interactivity'] as const;

/** `APPINSTALLER_CLI_ERROR_INSTALL_CANCELLED_BY_USER` (0x8A15010C), as Windows gives an exit code. */
export const WINGET_CANCELLED = 0x8a15010c;

/** `APPINSTALLER_CLI_ERROR_INSTALL_REBOOT_REQUIRED_TO_FINISH` and `…_REBOOT_INITIATED`: installed, a restart finishes it. */
const WINGET_RESTART = [0x8a150109, 0x8a15010b] as const;

/** `APPINSTALLER_CLI_ERROR_NO_APPLICATIONS_FOUND`: no such package, whatever language winget answers in. */
const WINGET_NOT_FOUND = 0x8a150014;

/**
 * Plans an install through winget, from its own index only. A package on the catalogue must have the publisher the
 * catalogue pins. Any other package is the person's to run: the publisher it names is its own word.
 */
@Injectable()
export class WindowsInstaller implements Installer {
  constructor(
    private readonly probes: PackageProbes,
    private readonly plans: InstallPlans,
    private readonly installs: PackageInstalls,
    private readonly catalogue: ToolCatalogue,
  ) {}

  /**
   * winget installs the pinned version. Just before, the id and the source must still be the plan's, and the publisher
   * both the plan's and the one the catalogue pins for the package: a stored plan cannot vouch for itself. A run Windows
   * may ask about is not the office's to end: the installer it starts has more rights.
   */
  async install(approved: ResolvedInstall): Promise<Result<true, InstallFailure>> {
    const { plan, elevation, publisher } = approved;
    if (plan.method !== 'winget' || elevation === 'you-run-it') {
      return Fail(new InstallFailure('you-run-it'));
    }
    const [output, askFailure] = await this.show(plan.packageId);
    if (askFailure) return Fail(new InstallFailure('unchecked'));
    if (output.code !== 0) {
      return Fail(new InstallFailure(this.isNoPackage(output) ? 'source-changed' : 'unchecked'));
    }
    const found = this.read(output.stdout);
    if (!found.id) return Fail(new InstallFailure('unchecked'));
    const pinned = this.catalogue
      .all()
      .find((tool) => tool.packages.winget === plan.packageId)?.wingetPublisher;
    if (
      !this.isOwn(found, plan.packageId) ||
      pinned === undefined ||
      found.publisher !== pinned ||
      publisher !== pinned
    ) {
      return Fail(new InstallFailure('source-changed'));
    }
    return this.installs.run({
      program: plan.program,
      args: plan.argv,
      canStop: elevation === 'none',
      cancelCodes: [WINGET_CANCELLED],
      doneCodes: WINGET_RESTART,
    });
  }

  async installedVersion(plan: InstallPlan): Promise<Result<string | undefined, InstallFailure>> {
    const [output] = await this.probes.ask('winget', [
      'list',
      '--id',
      plan.packageId,
      '--exact',
      '--source',
      WINGET_SOURCE,
      ...QUIET,
    ]);
    if (output?.code === WINGET_NOT_FOUND) return Ok(undefined);
    // A table: the version is the column after the id.
    const rows = output?.code === 0 ? output.stdout.split(/\r?\n/) : [];
    for (const line of rows) {
      const words = line.trim().split(/\s+/);
      const at = words.findIndex((word) => word.toLowerCase() === plan.packageId.toLowerCase());
      const version = at >= 0 ? this.probes.version(words[at + 1]) : undefined;
      if (version) return Ok(version);
    }
    return Fail(new InstallFailure('unchecked'));
  }

  private show(id: string) {
    return this.probes.ask('winget', [
      'show',
      '--id',
      id,
      '--exact',
      '--source',
      WINGET_SOURCE,
      ...QUIET,
    ]);
  }

  private isNoPackage(output: {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
  }): boolean {
    return (
      output.code === WINGET_NOT_FOUND ||
      /No package found/i.test(`${output.stdout}\n${output.stderr}`)
    );
  }

  /** Whether winget answered with the package asked about, from its own source. */
  private isOwn(found: { id?: string; source?: string }, id: string): boolean {
    return (
      found.id?.toLowerCase() === id.toLowerCase() &&
      (!found.source || found.source === WINGET_SOURCE)
    );
  }

  async resolve(request: PackageRequest): Promise<Result<ResolvedInstall, ResolveFailure>> {
    const [id, idFailure] = this.probes.idFor('winget', request);
    if (idFailure) return Fail(idFailure);
    const [output, askFailure] = await this.show(id);
    if (askFailure) return Fail(askFailure);
    if (output.code !== 0) {
      return Fail(
        this.isNoPackage(output)
          ? await this.probes.notFound('winget', request, id, {
              program: 'winget',
              args: ['search', id.replace(/\..*$/, ''), '--source', WINGET_SOURCE, ...QUIET],
            })
          : new ResolveFailure('probe-failed', 'Could not ask winget about the package.'),
      );
    }
    const found = this.read(output.stdout);
    // No `Found … [id]` line: the answer is in a language or shape the office cannot read, which says nothing of the source.
    if (!found.id) {
      return Fail(
        new ResolveFailure(
          'probe-failed',
          'The answer of winget about the package could not be read.',
        ),
      );
    }
    if (!this.isOwn(found, id)) {
      return Fail(
        new ResolveFailure(
          'untrusted-source',
          `winget did not answer with ${id} from its own ${WINGET_SOURCE} source.`,
        ),
      );
    }
    if (!found.version)
      return Fail(new ResolveFailure('probe-failed', 'winget gave no version for the package.'));
    const pinned = request.known?.wingetPublisher;
    if (request.known && (pinned === undefined || pinned !== found.publisher)) {
      return Fail(
        new ResolveFailure(
          'publisher-changed',
          `The publisher of ${id} changed: winget now says ${found.publisher ?? 'nothing'}, not ${pinned ?? 'the pinned one'}. Review it before it is installed.`,
        ),
      );
    }
    // The plan asks for the user's scope. A package that lists scopes and not that one installs for the machine, and Windows asks.
    // A package that lists none keeps the user's scope too, but its installer may raise its own rights, so the plan says the system may ask.
    const machine = found.scopes.length > 0 && !found.scopes.includes('user');
    const [plan, planFailure] = this.plans.build({
      method: 'winget',
      packageId: id,
      version: found.version,
      scope: machine ? 'machine' : 'user',
    });
    if (planFailure) return Fail(new ResolveFailure('invalid', planFailure.message));
    return Ok({
      plan,
      source: WINGET_SOURCE,
      ...(found.publisher ? { publisher: found.publisher } : {}),
      publisherVerified: request.known !== undefined,
      scope: machine ? 'machine' : 'user',
      elevation: this.elevation(request, found.scopes),
      command: plan.display,
      known: request.known !== undefined,
      managerSays: this.probes.says({
        publisher: found.publisher,
        homepage: found.homepage,
        description: found.description,
      }),
    });
  }

  /** Only a package that lists the user's scope, and no other claim, is sure never to ask: with no scope listed, or the machine's alone, Windows may show a prompt. */
  private elevation(request: PackageRequest, scopes: string[]): InstallElevation {
    if (!request.known) return 'you-run-it';
    return !scopes.includes('user') ? 'os-prompt' : 'none';
  }

  /** What `winget show` printed, as data: the package it found, its version, publisher, homepage, description, source and the scopes it lists. */
  private read(stdout: string) {
    const line = (pattern: RegExp): string | undefined => pattern.exec(stdout)?.[1]?.trim();
    const scopes = (stdout.match(/^\s*(?:Installer\s+)?Scope:\s*\w+\s*$/gim) ?? []).map((scope) =>
      scope
        .replace(/^.*:\s*/, '')
        .trim()
        .toLowerCase(),
    );
    return {
      id: line(/^Found .*\[([^\]]+)\]\s*$/m),
      version: line(/^Version:\s*(\S+)\s*$/m),
      publisher: line(/^Publisher:\s*(.+)$/m),
      homepage: line(/^Homepage:\s*(.+)$/m),
      description: line(/^Description:\s*(.+)$/m),
      source: line(/^Source:\s*(\S+)\s*$/m),
      scopes,
    };
  }
}
