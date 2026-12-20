import type { SelectOption } from '@cubo/contract/kernel/AgentActivity';
import type { HarnessCompaction, SessionCommand } from '@cubo/contract/kernel/Compaction';
import type { TierMap } from '@cubo/contract/kernel/Models';
import type { RunMode } from '@cubo/contract/kernel/RunMode';

export type HarnessLaunch =
  | { readonly kind: 'bundled'; readonly entry: 'claude-agent-acp' }
  | { readonly kind: 'command'; readonly command: string; readonly args: readonly string[] };

export type AuthMethod = {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
};

export type HarnessProbe = {
  readonly agentName: string;
  readonly agentVersion?: string;
  readonly models: readonly SelectOption[];
  /** The effort levels its default model offers, when the harness lets you choose one. */
  readonly efforts?: readonly SelectOption[];
  readonly modes: readonly SelectOption[];
  readonly authMethods: readonly AuthMethod[];
  readonly supportsResume: boolean;
  readonly needsSignIn: boolean;
  /** The slash commands it offered in a new session, such as the one that compacts its context. */
  readonly commands?: readonly SessionCommand[];
  readonly probedAt: string;
};

export type Harness = {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly launch: HarnessLaunch;
  readonly env: Readonly<Record<string, string>>;
  readonly modeMap: Readonly<Partial<Record<RunMode, string>>>;
  readonly builtIn: boolean;
  readonly probe?: HarnessProbe;
  /** The model each tier runs on this harness; a tier without one runs the harness's default model. */
  readonly tierMap?: TierMap;
  /** How the office compacts its sessions; left out, with the compact command the harness advertises. */
  readonly compaction?: HarnessCompaction;
};

/**
 * A harness as a HARNESS.md describes it: everything but its environment, of which it holds only the variables' names;
 * the user types their values when they save.
 */
export type HarnessDraft = {
  readonly input: Omit<HarnessInput, 'env'>;
  readonly envNames: readonly string[];
};

export type HarnessInput = {
  readonly name: string;
  readonly description?: string;
  readonly command: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly modeMap?: Readonly<Partial<Record<RunMode, string>>>;
};
