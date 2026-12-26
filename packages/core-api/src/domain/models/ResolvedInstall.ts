import type { InstallPlan } from './InstallPlan';

/** How the install gets the rights it needs: none; the system's own consent dialog; or the person types the command themselves. */
export type InstallElevation = 'none' | 'os-prompt' | 'you-run-it';

/** What the package manager says about the package, as plain text: never the office's own words. */
export type ManagerSays = Readonly<
  Partial<Record<'homepage' | 'description' | 'publisher' | 'origin' | 'tap', string>>
>;

/** The best install found for a tool, with what a person needs to decide on it. Nothing here has run. */
export type ResolvedInstall = {
  readonly plan: InstallPlan;
  /** Where the package comes from: `homebrew/core`, `Ubuntu noble main`, `winget`. */
  readonly source: string;
  /** What the package names as its publisher (winget). */
  readonly publisher?: string;
  /** True only when the publisher is the one the catalogue pins. */
  readonly publisherVerified: boolean;
  readonly scope: 'user' | 'machine';
  readonly elevation: InstallElevation;
  /** The command as it is shown, and copied when the person runs it: with `sudo` where they must. */
  readonly command: string;
  /** On the catalogue. */
  readonly known: boolean;
  readonly managerSays: ManagerSays;
};
