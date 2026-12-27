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
  /** Why the office cannot install here, with the package ids the person can install in their own way. */
  readonly cannotInstall?: {
    readonly message: string;
    readonly ids: Readonly<Record<string, string>>;
  };
  readonly createdAt: string;
};
