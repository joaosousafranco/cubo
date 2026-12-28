import {
  TOOL_PROPOSAL_STATES,
  type ToolInstallView,
  type ToolProposalViewState,
} from '@cubo/contract/kernel/ToolsForScripts';

import type { ResolvedInstall } from './ResolvedInstall';
import type { ResolveWhy } from './ResolveFailure';
import type { PackageManager } from './ToolCatalogue';

export { TOOL_PROPOSAL_STATES };

/** Where a proposal is: `pending` waits for the user; the others follow from what the user and the install did. */
export type ToolProposalState = ToolProposalViewState;

/** An approval the office has not begun to install this long after it was given is no longer one. */
export const APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

/** At most this many tool proposals come from one task, joins included. */
export const MAX_TOOL_PROPOSALS = 2;
/** At most this many proposals wait for the user on one floor: a floor's list is read by a person. */
export const MAX_PENDING_PER_FLOOR = 10;
/** The longest the agent's own words may be. */
export const MAX_WHY = 300;
export const MAX_INSTEAD = 200;
export const MAX_EVIDENCE = 500;

/**
 * An install found for a proposal, sealed: it was built by `InstallPlans`, and `digest` is the SHA-256 of all of it, so the
 * card the user saw and the plan the office would run are one. Only `ProposedPlans` makes one or accepts a stored one.
 */
export type ProposedInstall = ResolvedInstall & {
  readonly digest: string;
  /** Whether the command names the version. Homebrew has no way to: it installs the formula's current version. */
  readonly pinned: boolean;
  /** The catalogue tools the name or an id looks like. */
  readonly looksLike: readonly string[];
};

/** Why the office cannot install a tool here, kept with the proposal so the person sees what to install their own way. */
export type CannotInstall = {
  readonly why: ResolveWhy;
  readonly message: string;
  readonly ids: Readonly<Partial<Record<PackageManager, string>>>;
};

/** The package one manager would install. */
export type ShownPackage = { readonly manager: PackageManager; readonly id: string };

/** What is kept of an approval and of the install it led to. */
export type InstallRecord = ToolInstallView & { readonly approvedAt: string };

/** A tool an agent asks the user to let the office install. */
export type ToolProposal = {
  readonly id: string;
  readonly floorId: string;
  /** The tool's name: a catalogue name, or one checked as a short word. */
  readonly tool: string;
  /** The package id each manager gives it. */
  readonly ids: Readonly<Partial<Record<PackageManager, string>>>;
  /** The agent's own words: shown to the user as the agent's, never as the office's. */
  readonly why: string;
  readonly instead?: string;
  readonly evidence?: string;
  /** Every task that asked for it. */
  readonly taskIds: readonly string[];
  /** The install the user decides on. Present from the proposal's first save, unless the office cannot install here. */
  readonly plan?: ProposedInstall;
  readonly cannotInstall?: CannotInstall;
  /** The approval and what became of it; absent until the person approves. */
  readonly install?: InstallRecord;
  /** Of a declined or skipped proposal whose plan no longer verifies: the package its card showed. */
  readonly shown?: ShownPackage;
  readonly state: ToolProposalState;
  readonly createdAt: string;
  readonly updatedAt: string;
};
