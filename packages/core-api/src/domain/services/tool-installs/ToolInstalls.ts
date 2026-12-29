import type { ToolInstallView } from '@cubo/contract/kernel/ToolsForScripts';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolVersionTexts } from '@cubo/contract/kernel/ToolsForScripts';
import type { Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { InstallerOutput } from '../../models/InstallerOutput';
import type { InstallFailure, InstallWhy } from '../../models/InstallFailure';
import type { ProposedInstall } from '../../models/ToolProposal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccountDetails } from '../../ports/AccountDetails';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Installer } from '../../ports/Installer';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeSecrets } from '../../ports/OfficeSecrets';
import type { InstallDone } from '../package-installs/PackageInstalls';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolsService } from '../tools-service/ToolsService';

/** How an approved install ended, as the proposal keeps it. */
export type InstallOutcome = Omit<ToolInstallView, 'approvedVersion'> & {
  readonly state: 'installed' | 'failed' | 'cancelled';
};

/** Told when a run goes past its time limit and is still waited for. */
export type Overdue = () => Promise<void>;

/** The failures after which the manager's record may still say something. */
const RECORD_READ: readonly InstallWhy[] = ['exited', 'timed-out', 'other-version'];

/** What would break a log line in two. The cleaner has already dropped `\r` and the Unicode line separators. */
const LINE_BREAKS = /[\t\n]+/g;

const settled = (): void => undefined;
const unheard: Overdue = async () => undefined;

/**
 * Runs approved installs, one at a time for the whole computer, because package managers hold a lock. What the manager
 * records afterwards is what counts, never a command found on the `PATH`. What the installer printed is cleaned here and
 * goes to the proposal's card only.
 */
@Injectable()
export class ToolInstalls {
  private last: Promise<void> = Promise.resolve();

  constructor(
    private readonly installer: Installer,
    private readonly tools: ToolsService,
    private readonly output: InstallerOutput,
    private readonly versions: ToolVersionTexts,
    private readonly account: AccountDetails,
    private readonly secrets: OfficeSecrets,
  ) {}

  /** Adds a job behind the ones before it. One that throws does not stop the ones after it. */
  queue(job: () => Promise<void>): void {
    this.last = this.last.then(job).catch(settled);
  }

  /** Ends when every job queued so far has. */
  idle(): Promise<void> {
    return this.last;
  }

  /**
   * Runs the plan a person approved and says how it ended. A run still going at its time limit is waited for, so the
   * manager's lock is free when this ends.
   */
  async run(approved: ProposedInstall, overdue: Overdue = unheard): Promise<InstallOutcome> {
    const end = await this.ended(await this.installer.install(approved), overdue);
    const outcome = await this.outcomeOf(approved, end);
    // A look that fails changes nothing of how the install ended.
    await this.tools.checkAfterInstall().catch(settled);
    return outcome;
  }

  /** Why a run failed inside the office, safe for the server's log, in one line. */
  async cause(error: unknown): Promise<string> {
    const detail = await this.detailOf(String(error));
    return detail.replace(LINE_BREAKS, ' ') || 'not shown';
  }

  private async ended(
    run: Result<InstallDone, InstallFailure>,
    overdue: Overdue,
  ): Promise<Result<InstallDone, InstallFailure>> {
    const [, failure] = run;
    if (failure?.why !== 'still-running' || !failure.ended) return run;
    await overdue();
    return this.ended(await failure.ended, overdue);
  }

  private async outcomeOf(
    approved: ProposedInstall,
    [done, failure]: Result<InstallDone, InstallFailure>,
  ): Promise<InstallOutcome> {
    if (failure) {
      const detail = await this.detailOf(failure.output);
      return {
        state: failure.why === 'cancelled' ? 'cancelled' : 'failed',
        why: failure.why,
        // A manager can end with an error after the package is in place.
        ...(RECORD_READ.includes(failure.why) ? await this.recorded(approved) : {}),
        ...(detail ? { detail } : {}),
      };
    }
    const [version, unread] = await this.installer.installedVersion(approved.plan);
    // Before the restart the manager may not record it yet.
    const restart = done === 'restart-pending';
    if (!restart && !unread && version === undefined) {
      return { state: 'failed', why: 'missing-after' };
    }
    const installed = this.versions.readable(version);
    return {
      state: 'installed',
      ...(installed ? { installedVersion: installed } : {}),
      ...(restart ? { restartPending: true as const } : {}),
      ...(!restart && unread ? { unconfirmed: true as const } : {}),
    };
  }

  private async recorded(approved: ProposedInstall): Promise<{ installedVersion?: string }> {
    const [version] = await this.installer.installedVersion(approved.plan);
    const installed = this.versions.readable(version);
    return installed ? { installedVersion: installed } : {};
  }

  /** Nothing when the office cannot read the secrets it has to hide: showing none is better than showing one. */
  private async detailOf(output: string): Promise<string> {
    if (output === '') return '';
    const [secrets, unread] = await this.secrets.list();
    return unread ? '' : this.output.clean(output, this.account.account(), secrets);
  }
}
