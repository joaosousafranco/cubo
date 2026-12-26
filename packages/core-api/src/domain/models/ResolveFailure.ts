import { Failure } from '@jsfsi-core/ts-crossplatform';

import type { PackageManager } from './ToolCatalogue';

/**
 * Why no install could be planned:
 * - `invalid`: an id or version is not shaped like the manager's own;
 * - `id-differs`: the agent named another id than the catalogue's for a tool the catalogue knows;
 * - `manager-missing`: the package manager is not at its fixed place on this system;
 * - `not-in-manager`: the manager is there and does not have the catalogue tool's package;
 * - `not-found`: it does not have the package an agent named (the failure lists near names);
 * - `untrusted-source`: the package comes from somewhere other than the system's own archive, core tap or winget index;
 * - `publisher-changed`: a catalogue tool's publisher is not the one pinned;
 * - `unsupported-system`: nothing here can install (the failure lists the package ids);
 * - `probe-failed`: the manager did not answer, or not in a way the office can read.
 */
export type ResolveWhy =
  | 'invalid'
  | 'id-differs'
  | 'manager-missing'
  | 'not-in-manager'
  | 'not-found'
  | 'untrusted-source'
  | 'publisher-changed'
  | 'unsupported-system'
  | 'probe-failed';

/** An install that cannot be planned, with a reason an agent and a person can read. */
export class ResolveFailure extends Failure {
  constructor(
    public readonly why: ResolveWhy,
    public readonly message: string,
    /** Up to five names the manager's own search gave, each shaped as an id: the agent may propose again with one. */
    public readonly nearNames: readonly string[] = [],
    /** The package ids per manager, for a system that cannot install: the person installs it their own way. */
    public readonly ids: Readonly<Partial<Record<PackageManager, string>>> = {},
  ) {
    super();
  }
}
