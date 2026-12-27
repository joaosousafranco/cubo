import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { InstallFailure } from '../../domain/models/InstallFailure';
import type { InstallPlan } from '../../domain/models/InstallPlan';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { InstallPlans } from '../../domain/models/InstallPlans';
import type { PackageRequest } from '../../domain/models/PackageRequest';
import type { ResolvedInstall } from '../../domain/models/ResolvedInstall';
import { ResolveFailure } from '../../domain/models/ResolveFailure';
import type { Installer } from '../../domain/ports/Installer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { InstallHost } from '../../domain/ports/InstallHost';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PackageInstalls } from '../../domain/services/package-installs/PackageInstalls';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PackageProbes } from '../../domain/services/package-probes/PackageProbes';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type ArchiveFamily, OsRelease } from '../os-release/OsRelease';

/**
 * What each archive's own package files say of themselves (`o=` for the origin, `l=` for the label), and the hosts it is
 * served from. Ubuntu's `-updates` and `-security` suites publish `Ubuntu` for both; Debian's `security.debian.org`
 * publishes the label `Debian-Security`, with the origin `Debian`.
 */
const ARCHIVES: Readonly<
  Record<
    ArchiveFamily,
    {
      readonly label: string;
      readonly labels: readonly string[];
      readonly hosts: readonly string[];
    }
  >
> = {
  ubuntu: {
    label: 'Ubuntu',
    labels: ['Ubuntu'],
    hosts: ['archive.ubuntu.com', 'security.ubuntu.com', 'ports.ubuntu.com'],
  },
  debian: {
    label: 'Debian',
    labels: ['Debian', 'Debian-Security'],
    hosts: ['deb.debian.org', 'security.debian.org', 'ftp.debian.org'],
  },
};

/** `apt-get` for `pkexec`, which would otherwise look it up itself. */
const APT_GET = '/usr/bin/apt-get';

/** The polkit action `pkexec` asks about when a program has no action of its own. */
const PKEXEC_ACTION = 'org.freedesktop.policykit.exec';

/** How `pkexec` exits when the person closes its dialog. */
const PKEXEC_DISMISSED = 126;

/** A line of the version table that opens a version: `1.7.1-3 500`, or `*** 1.6-2 100` for the installed one. */
const VERSION_LINE = /^\s*(?:\*\*\*\s+)?(\S+)\s+\d+\s*$/;

/** A line of a version's places: a priority, then where the version is offered from, then (for a remote place) its suite. */
const PLACE_LINE = /^\s*\d+\s+(\S+)(?:\s+(\S+))?/;

/** The place of the installed version: it is not a source the candidate comes from. */
const DPKG_STATUS = '/var/lib/dpkg/status';

type Source = { readonly url: string; readonly place: string };

/** A package file of the system, as `apt-cache policy` lists it: where it is fetched from and what its release says. */
type PackageFile = { readonly key: string; readonly release: ReadonlyMap<string, string> };

/**
 * Plans an install through apt, from the system's own archive only. apt needs root: a person with a desktop session sees
 * the system's own dialog; without one the person runs the command themselves.
 */
@Injectable()
export class DebianInstaller implements Installer {
  constructor(
    private readonly probes: PackageProbes,
    private readonly plans: InstallPlans,
    private readonly host: InstallHost,
    private readonly osRelease: OsRelease,
    private readonly installs: PackageInstalls,
  ) {}

  /**
   * The approved version is pinned in the arguments, so it must still be offered, and only by the system's own archive.
   * apt runs as root through `pkexec`, whose dialog is the person's last word; the office cannot end it once started.
   * `pkexec` never asks on a terminal here: with no dialog to show, it fails.
   */
  async install(approved: ResolvedInstall): Promise<Result<true, InstallFailure>> {
    const { plan, elevation } = approved;
    if (plan.method !== 'apt' || elevation !== 'os-prompt') {
      return Fail(new InstallFailure('you-run-it'));
    }
    const archive = this.osRelease.parse((await this.host.osRelease()) ?? '').archive;
    if (!archive) return Fail(new InstallFailure('unchecked'));
    const [policy] = await this.probes.ask('apt-cache', ['policy', plan.packageId]);
    const [files] = await this.probes.ask('apt-cache', ['policy']);
    if (policy?.code !== 0 || !files) return Fail(new InstallFailure('unchecked'));
    const [, originFailure] = await this.officialOrigin(
      archive,
      this.sourcesOf(policy.stdout, plan.version),
      this.packageFiles(files.stdout),
    );
    if (originFailure) return Fail(new InstallFailure('source-changed'));
    if (!(await this.asksAtTheScreen())) return Fail(new InstallFailure('you-run-it'));
    return this.installs.run({
      program: 'pkexec',
      args: ['--disable-internal-agent', APT_GET, ...plan.argv],
      canStop: false,
      cancelCodes: [PKEXEC_DISMISSED],
    });
  }

  async installedVersion(plan: InstallPlan): Promise<string | undefined> {
    const [output] = await this.probes.ask('dpkg-query', [
      '-W',
      // biome-ignore lint/suspicious/noTemplateCurlyInString: dpkg-query's own field syntax
      '-f=${Version}',
      plan.packageId,
    ]);
    return output?.code === 0 ? this.probes.version(output.stdout.trim()) : undefined;
  }

  /**
   * Whether the system's dialog will be shown, and every time: there is a desktop session, `pkexec` is there, and polkit
   * asks for the administrator's password without keeping it. A kept login (`auth_admin_keep`) would let the next
   * `pkexec`, an agent's own, become root unasked.
   */
  private async asksAtTheScreen(): Promise<boolean> {
    if (!(await this.host.hasProgram('pkexec')) || !this.host.hasDesktopSession()) return false;
    const [output] = await this.probes.ask('pkaction', ['--action-id', PKEXEC_ACTION, '--verbose']);
    return output?.code === 0 && /^\s*implicit active:\s*auth_admin\s*$/m.test(output.stdout);
  }

  async resolve(request: PackageRequest): Promise<Result<ResolvedInstall, ResolveFailure>> {
    const [id, idFailure] = this.probes.idFor('apt', request);
    if (idFailure) return Fail(idFailure);
    const archive = this.osRelease.parse((await this.host.osRelease()) ?? '').archive;
    if (!archive) {
      return Fail(
        new ResolveFailure(
          'unsupported-system',
          'This system is not one the office can install on.',
          [],
          {
            ...request.known?.packages,
            ...request.ids,
          },
        ),
      );
    }
    const [policy, policyFailure] = await this.probes.ask('apt-cache', ['policy', id]);
    if (policyFailure) return Fail(policyFailure);
    const candidate = /^\s*Candidate:\s*(\S+)\s*$/m.exec(policy.stdout)?.[1];
    if (policy.code !== 0 || !candidate || candidate === '(none)') {
      return Fail(
        await this.probes.notFound('apt', request, id, {
          program: 'apt-cache',
          args: ['search', '--names-only', id],
        }),
      );
    }
    const sources = this.sourcesOf(policy.stdout, candidate);
    const [files, filesFailure] = await this.probes.ask('apt-cache', ['policy']);
    if (filesFailure) return Fail(filesFailure);
    const [origin, originFailure] = await this.officialOrigin(
      archive,
      sources,
      this.packageFiles(files.stdout),
    );
    if (originFailure) return Fail(originFailure);
    const [plan, planFailure] = this.plans.build({
      method: 'apt',
      packageId: id,
      version: candidate,
    });
    if (planFailure) return Fail(new ResolveFailure('invalid', planFailure.message));
    const asked = await this.asksAtTheScreen();
    return Ok({
      plan,
      source: origin,
      publisherVerified: false,
      scope: 'machine',
      elevation: asked ? 'os-prompt' : 'you-run-it',
      command: `${asked ? 'pkexec' : 'sudo'} ${plan.display}`,
      known: request.known !== undefined,
      managerSays: this.probes.says({ origin }),
    });
  }

  /**
   * Whether every place the candidate comes from is the system's own archive, by what its release file says (`o=` and
   * `l=` both) and by the site it is fetched from: the archive's hosts, or the mirrors the system's own sources use.
   * What the package files say of themselves is not enough alone: an added repository can claim any origin.
   */
  private async officialOrigin(
    archive: ArchiveFamily,
    sources: readonly Source[],
    files: readonly PackageFile[],
  ): Promise<Result<string, ResolveFailure>> {
    const known = ARCHIVES[archive];
    const hosts = new Set([...known.hosts, ...(await this.host.aptMirrorHosts())]);
    const refusal = new ResolveFailure(
      'untrusted-source',
      `The package does not come only from ${known.label}'s own archive.`,
    );
    if (sources.length === 0) return Fail(refusal);
    for (const source of sources) {
      const release = files.find((file) => file.key === `${source.url} ${source.place}`)?.release;
      const host = this.hostOf(source.url);
      const fits =
        release?.get('o') === known.label &&
        known.labels.includes(release.get('l') ?? '') &&
        host !== undefined &&
        hosts.has(host);
      if (!fits) return Fail(refusal);
    }
    const first = files.find(
      (file) => file.key === `${sources[0]?.url} ${sources[0]?.place}`,
    )?.release;
    return Ok([known.label, first?.get('a'), first?.get('c')].filter(Boolean).join(' '));
  }

  /**
   * The places the candidate version is offered from, in the version table of `apt-cache policy <id>`: every one but
   * the installed version's dpkg status file. A place that is not a remote one (`file:`, `cdrom:`) is kept, so it is
   * refused later, not ignored.
   */
  private sourcesOf(policy: string, candidate: string): readonly Source[] {
    const lines = policy.split(/\r?\n/);
    const sources: Source[] = [];
    let inCandidate = false;
    for (const line of lines.slice(lines.findIndex((each) => /Version table:/.test(each)) + 1)) {
      const version = VERSION_LINE.exec(line)?.[1];
      if (version !== undefined) {
        inCandidate = version === candidate;
        continue;
      }
      const [, url, place] = PLACE_LINE.exec(line) ?? [];
      if (inCandidate && url && url !== DPKG_STATUS) sources.push({ url, place: place ?? '' });
    }
    return sources;
  }

  /** The package files of `apt-cache policy` with no argument: each remote one with the fields of its `release` line. */
  private packageFiles(policy: string): readonly PackageFile[] {
    const files: PackageFile[] = [];
    let key: string | undefined;
    for (const line of policy.split(/\r?\n/)) {
      const file = /^\s*\d+\s+(\S+:\/\/\S+)\s+(\S+)\s/.exec(line);
      if (file?.[1] && file[2]) {
        key = `${file[1]} ${file[2]}`;
        continue;
      }
      const release = /^\s+release\s+(\S+)\s*$/.exec(line)?.[1];
      if (key && release) {
        files.push({
          key,
          release: new Map(
            release.split(',').flatMap((pair) => {
              const [name, ...value] = pair.split('=');
              return name && value.length > 0 ? [[name, value.join('=')] as const] : [];
            }),
          ),
        });
        key = undefined;
      }
    }
    return files;
  }

  private hostOf(url: string): string | undefined {
    try {
      return new URL(url).hostname.toLowerCase() || undefined;
    } catch {
      return undefined;
    }
  }
}
