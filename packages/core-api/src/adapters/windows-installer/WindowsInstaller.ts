import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { InstallPlans } from '../../domain/models/InstallPlans';
import type { PackageRequest } from '../../domain/models/PackageRequest';
import type { InstallElevation, ResolvedInstall } from '../../domain/models/ResolvedInstall';
import { ResolveFailure } from '../../domain/models/ResolveFailure';
import type { Installer } from '../../domain/ports/Installer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PackageProbes } from '../../domain/services/package-probes/PackageProbes';

/** The only source the office plans a winget install from. */
export const WINGET_SOURCE = 'winget';

const QUIET = ['--accept-source-agreements', '--disable-interactivity'] as const;

/**
 * Plans an install through winget, from its own index only. A package on the catalogue must have the publisher the
 * catalogue pins. Any other package is the person's to run: the publisher it names is its own word.
 */
@Injectable()
export class WindowsInstaller implements Installer {
  constructor(
    private readonly probes: PackageProbes,
    private readonly plans: InstallPlans,
  ) {}

  async resolve(request: PackageRequest): Promise<Result<ResolvedInstall, ResolveFailure>> {
    const [id, idFailure] = this.probes.idFor('winget', request);
    if (idFailure) return Fail(idFailure);
    const [output, askFailure] = await this.probes.ask('winget', [
      'show',
      '--id',
      id,
      '--exact',
      '--source',
      WINGET_SOURCE,
      ...QUIET,
    ]);
    if (askFailure) return Fail(askFailure);
    if (output.code !== 0) {
      return Fail(
        /No package found/i.test(`${output.stdout}\n${output.stderr}`)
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
    if (
      found.id.toLowerCase() !== id.toLowerCase() ||
      (found.source && found.source !== WINGET_SOURCE)
    ) {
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
