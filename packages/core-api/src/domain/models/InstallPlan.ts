import type { PackageManager } from './ToolCatalogue';

/** An install the office could run: the program and its argument list, each built only from checked ids and versions. */
export type InstallPlan = {
  readonly method: PackageManager;
  readonly program: string;
  readonly argv: readonly string[];
  /** The package id, as the manager names it. */
  readonly packageId: string;
  readonly version: string;
  /** The command as a person would type it, each part quoted when it needs it. */
  readonly display: string;
};
