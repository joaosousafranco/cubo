/** How a repository was reached: git over https, or over ssh when https could not. */
export type SourceRoute = 'https' | 'ssh';

/** Where a git source's last sync stands. */
export type SyncState = 'syncing' | 'synced' | 'failed';

/** A git source's last sync: while it runs, what it brought, or why it failed. */
export type SourceSync = {
  readonly state: SyncState;
  /** When it last changed. */
  readonly at: string;
  readonly route?: SourceRoute;
  /** The commit the library's copies come from. */
  readonly commit?: string;
  readonly skills?: number;
  readonly agentTypes?: number;
  /** The names it left out because the library has them from elsewhere: the first by name wins. */
  readonly taken?: readonly string[];
  /** How many skills and types it left out because it could not read them (or the office lacks their harness). */
  readonly unreadable?: number;
  /** Why it failed. */
  readonly message?: string;
};
