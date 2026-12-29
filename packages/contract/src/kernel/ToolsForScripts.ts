/** How long the office waits for a tool to say its version, in milliseconds. */
export const VERSION_TIMEOUT_MS = 2000;

/** Where a tool of the catalogue stands on this computer: on the `PATH`, not there, or not possible to look. */
export type ToolState = 'installed' | 'missing' | 'unreadable';

/** One tool of the catalogue, by name and version only: never a path, a user name or an environment value. */
export type ToolStatus = {
  readonly name: string;
  readonly state: ToolState;
  /** What the tool said its version is; left out when it said nothing the office could read. */
  readonly version?: string;
};

/** The tools the office knows, and what the last check found; the same on every floor, because tools belong to the machine. */
export type ToolsSnapshot = {
  /** When the last check ended; left out before the first one has. */
  readonly checkedAt?: string;
  /** In the catalogue's order. */
  readonly tools: readonly ToolStatus[];
};

const READABLE_VERSION = /^[0-9A-Za-z.+~:_-]{1,40}$/;

/** What a version text may hold before it goes into a card, a prompt or a message: it came from a program's output. */
export class ToolVersionTexts {
  /** The text itself when it is one version-like word of at most 40 characters, else nothing (shown as unknown). */
  readable(text: string | undefined): string | undefined {
    return text !== undefined && READABLE_VERSION.test(text) ? text : undefined;
  }
}

export const TOOL_PROPOSAL_STATES = [
  'pending',
  'approved',
  'installing',
  'installed',
  'failed',
  'cancelled',
  'skipped',
  'declined',
  'cannot-install',
  'expired',
] as const;
export type ToolProposalViewState = (typeof TOOL_PROPOSAL_STATES)[number];

/** How an install gets the rights it needs: none; the system's own consent dialog; or the person runs the command. */
export type InstallElevationView = 'none' | 'os-prompt' | 'you-run-it';

/** What the package manager says about a package, as plain text. It is never the office's own words. */
export type ManagerSaysView = Readonly<
  Partial<Record<'homepage' | 'description' | 'publisher' | 'origin' | 'tap', string>>
>;

/** The install the office built for a proposal, as the card shows it. Only `command` is ever run, and only by the person. */
export type InstallPlanView = {
  readonly method: 'brew' | 'apt' | 'winget';
  /** What will run, shown exactly. */
  readonly command: string;
  readonly packageId: string;
  readonly version: string;
  /** Whether the command names the version: the macOS manager installs the formula's current one. */
  readonly pinned: boolean;
  readonly source: string;
  readonly publisher?: string;
  readonly publisherVerified: boolean;
  readonly scope: 'user' | 'machine';
  readonly elevation: InstallElevationView;
  /** On Cubo's catalogue. */
  readonly known: boolean;
  /** The catalogue tools the name or an id looks like. */
  readonly looksLike: readonly string[];
  readonly managerSays: ManagerSaysView;
  /** The SHA-256 of the stored plan: Approve sends it back, and a different stored plan is refused. */
  readonly digest: string;
};

/**
 * Why an approved install did not end installed:
 * - `source-changed`: the package no longer comes from where the plan said;
 * - `would-remove`: it would remove a package;
 * - `plan-changed`: the stored plan is not the approved one;
 * - `unchecked`: the package manager could not be asked, or its answer not read;
 * - `you-run-it` and `not-offered`: the office may not run it here;
 * - `exited`: the package manager ended with an error;
 * - `cancelled`: the person said no to the system's dialog;
 * - `restart-needed`: the computer must restart first;
 * - `timed-out`, `still-running`, `could-not-start`: it took too long, or never ran;
 * - `other-version`: another version than the approved one is installed;
 * - `missing-after`: the manager ended well and does not record the package;
 * - `office-stopped`: the office stopped before the install ended;
 * - `not-started`: the office stopped before the install began, so nothing ran;
 * - `declined`: the package was declined before the install began;
 * - `approval-expired`: the install did not begin within a day of the approval;
 * - `task-closed`: every task that asked for it closed before the install began;
 * - `office-error`: the office itself failed while it ran the install;
 * - `not-recorded`: the office could not save that the install was beginning, so it did not begin it.
 */
export const TOOL_INSTALL_ENDS = [
  'source-changed',
  'would-remove',
  'plan-changed',
  'unchecked',
  'you-run-it',
  'not-offered',
  'exited',
  'cancelled',
  'restart-needed',
  'timed-out',
  'still-running',
  'could-not-start',
  'other-version',
  'missing-after',
  'office-stopped',
  'not-started',
  'declined',
  'approval-expired',
  'task-closed',
  'office-error',
  'not-recorded',
] as const;
export type ToolInstallEnd = (typeof TOOL_INSTALL_ENDS)[number];

/** What became of an approved install, for the card. */
export type ToolInstallView = {
  /** The version the card showed when the person approved. */
  readonly approvedVersion: string;
  /** When the person approved: a card names it when it approves again, so one that is out of date starts nothing. */
  readonly approvedAt?: string;
  /** The version the package manager records; left out when it gave none. */
  readonly installedVersion?: string;
  readonly why?: ToolInstallEnd;
  /**
   * The end of what the installer printed, cleaned on a best-effort basis: plain text for the card, never markup. The
   * office puts it in no log and no message to an agent, but it is part of the office snapshot, which an agent can read.
   */
  readonly detail?: string;
  /** Installed, and it may work only after the computer restarts. */
  readonly restartPending?: true;
  /** The install ended without error and the package manager's record could not be read, so nothing confirms it. */
  readonly unconfirmed?: true;
  /** Still installing past its time limit: the installs behind it wait until it ends. */
  readonly overdue?: true;
};

/**
 * Why *Approve install* is not offered for a plan that could otherwise take it: the person runs this command themselves;
 * installing is not enabled on this system; a newer proposal of the tool replaced this one; or the package was declined.
 */
export type ApproveRefusedView = 'elevation' | 'system' | 'newer' | 'declined';

/** A tool an agent asked to install, and where the user's decision on it stands. */
export type ToolProposalView = {
  readonly id: string;
  readonly floorId: string;
  readonly tool: string;
  /** The agent's own words: shown as the agent's, as plain text. */
  readonly why: string;
  readonly instead?: string;
  readonly evidence?: string;
  /** Every task that asked for it. */
  readonly taskIds: readonly string[];
  readonly state: ToolProposalViewState;
  readonly plan?: InstallPlanView;
  /** Present once the person approved. */
  readonly install?: ToolInstallView;
  /** *Approve install* would be accepted now: a system where installing was tried, and a state that allows it. */
  readonly approveOffered?: true;
  readonly approveRefused?: ApproveRefusedView;
  /** Of an approval waiting its turn: when it stops counting. */
  readonly approvalExpiresAt?: string;
  /** Why the office cannot install here, with the package ids the person can install in their own way. */
  readonly cannotInstall?: {
    readonly message: string;
    readonly ids: Readonly<Record<string, string>>;
  };
  readonly createdAt: string;
  /** A failed install that a newer proposal of the tool replaced: it no longer waits for the user. */
  readonly replaced?: true;
};
