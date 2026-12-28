import { TOOL_INSTALL_ENDS } from '@cubo/contract/kernel/ToolsForScripts';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { MAX_INSTALL_DETAIL } from './InstallerOutput';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PackageIds } from './PackageIds';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PACKAGE_MANAGERS, type PackageManager, ToolCatalogue } from './ToolCatalogue';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolNames } from './ToolNames';
import {
  type InstallRecord,
  MAX_EVIDENCE,
  MAX_INSTEAD,
  MAX_WHY,
  type ShownPackage,
  TOOL_PROPOSAL_STATES,
  type ToolProposal,
} from './ToolProposal';

const WHYS = [
  'invalid',
  'id-differs',
  'manager-missing',
  'not-in-manager',
  'not-found',
  'untrusted-source',
  'publisher-changed',
  'unsupported-system',
  'probe-failed',
] as const;

const Text = z.string().max(2000);
const Id = z.string().min(1).max(200);
const Ids = z.partialRecord(z.enum(PACKAGE_MANAGERS), Text);

const Version = z.string().regex(/^[0-9A-Za-z.+~:_-]{1,40}$/);

const Install = z.object({
  approvedAt: z.string().max(40),
  approvedVersion: Version,
  installedVersion: Version.optional(),
  why: z.enum(TOOL_INSTALL_ENDS).optional(),
  detail: z
    .string()
    .max(2 * MAX_INSTALL_DETAIL)
    .optional(),
  restartPending: z.literal(true).optional(),
  unconfirmed: z.literal(true).optional(),
});

const Shown = z.object({ plan: z.object({ method: z.enum(PACKAGE_MANAGERS), packageId: Id }) });

/** A proposal as a file holds it, except its plan, which `ProposedPlans` reads. Keys it does not know are dropped. */
const Stored = z.object({
  id: Id,
  floorId: Id,
  tool: Text,
  ids: Ids,
  why: z.string().max(MAX_WHY),
  instead: z.string().max(MAX_INSTEAD).optional(),
  evidence: z.string().max(MAX_EVIDENCE).optional(),
  taskIds: z.array(Id).max(1000),
  plan: z.unknown().optional(),
  // A record that does not read is dropped, never the proposal with it: a decline must hold.
  install: Install.optional().catch(undefined),
  cannotInstall: z.object({ why: z.enum(WHYS), message: Text, ids: Ids }).optional(),
  state: z.enum(TOOL_PROPOSAL_STATES),
  createdAt: z.string().max(40),
  updatedAt: z.string().max(40),
});

/** What is kept of a decline that does not pass the full check: enough to go on refusing the tool. */
const StoredDecline = z.object({
  id: Id,
  floorId: Id,
  tool: Text,
  state: z.literal('declined'),
  ids: z.unknown().optional(),
  createdAt: z.unknown().optional(),
});

/**
 * The checker of what the proposals file holds. A file is data anyone can edit, so every proposal in it is parsed again:
 * its tool is a name the office accepts, its ids are shaped as their managers' (and are the catalogue's for a tool it
 * lists), its texts are no longer than an agent may write them. What does not pass is not a proposal.
 */
@Injectable()
export class StoredToolProposals {
  constructor(
    private readonly catalogue: ToolCatalogue,
    private readonly toolNames: ToolNames,
    private readonly packageIds: PackageIds,
  ) {}

  /** The proposal a stored value is, with its plan still as stored, or nothing when it is not a proposal. */
  read(stored: unknown): (Omit<ToolProposal, 'plan'> & { readonly plan?: unknown }) | undefined {
    const parsed = Stored.safeParse(stored);
    if (!parsed.success) return undefined;
    const { ids, cannotInstall, instead, evidence, plan, install, ...rest } = parsed.data;
    const known = this.catalogue.find(rest.tool);
    if (!known && this.toolNames.check(rest.tool)[1]) return undefined;
    if (!this.idsFit(ids, known?.packages)) return undefined;
    if (cannotInstall && !this.idsFit(cannotInstall.ids, undefined)) return undefined;
    return {
      ...rest,
      ids: this.withoutGaps(ids),
      ...(instead === undefined ? {} : { instead }),
      ...(evidence === undefined ? {} : { evidence }),
      ...(plan === undefined ? {} : { plan }),
      ...(install ? { install: this.record(install) } : {}),
      ...(cannotInstall
        ? { cannotInstall: { ...cannotInstall, ids: this.withoutGaps(cannotInstall.ids) } }
        : {}),
    };
  }

  /**
   * A decline that is not a proposal any more, kept as the decline it was: the user said no to this tool on this floor, and
   * a file edit or a rule that changed since must not turn that into a yes. It keeps its floor, its tool and the ids that
   * are shaped as ids, and nothing else.
   */
  readDecline(stored: unknown): ToolProposal | undefined {
    const parsed = StoredDecline.safeParse(stored);
    if (!parsed.success) return undefined;
    const { id, floorId, tool, state, ids, createdAt } = parsed.data;
    if (!this.catalogue.find(tool) && this.toolNames.check(tool)[1]) return undefined;
    const when = typeof createdAt === 'string' && createdAt.length <= 40 ? createdAt : '';
    return {
      id,
      floorId,
      tool,
      state,
      ids: this.shapedIds(ids),
      why: '',
      taskIds: [],
      createdAt: when,
      updatedAt: when,
    };
  }

  /**
   * The package a stored plan's card showed, read from a plan that no longer verifies: its manager and an id shaped as
   * that manager's, or nothing. It only ever narrows what a decision covers to what was on the card.
   */
  shownBy(plan: unknown): ShownPackage | undefined {
    const parsed = Shown.safeParse({ plan: this.planOf(plan) });
    if (!parsed.success) return undefined;
    const { method, packageId } = parsed.data.plan;
    return this.packageIds.check(method, packageId)[1]
      ? undefined
      : { manager: method, id: packageId };
  }

  /** The install plan inside a stored sealed plan, which holds it under `plan`. */
  private planOf(sealed: unknown): unknown {
    return z.object({ plan: z.unknown() }).safeParse(sealed).data?.plan;
  }

  /** Zod's optional keys may be there with nothing: a record holds only what it has. */
  private record(data: z.output<typeof Install>): InstallRecord {
    const { installedVersion, why, detail, restartPending, unconfirmed, ...rest } = data;
    return {
      ...rest,
      ...(installedVersion === undefined ? {} : { installedVersion }),
      ...(why === undefined ? {} : { why }),
      ...(detail === undefined ? {} : { detail }),
      ...(restartPending === undefined ? {} : { restartPending }),
      ...(unconfirmed === undefined ? {} : { unconfirmed }),
    };
  }

  /** The ids of a value that may hold some: each manager's own entry is kept when it is an id shaped as its manager's, whatever else the value holds. */
  private shapedIds(value: unknown): Partial<Record<PackageManager, string>> {
    const entries =
      typeof value === 'object' && value !== null && !Array.isArray(value)
        ? new Map(Object.entries(value))
        : new Map<string, unknown>();
    const kept: Partial<Record<PackageManager, string>> = {};
    for (const manager of PACKAGE_MANAGERS) {
      const id = Text.safeParse(entries.get(manager));
      if (id.success && !this.packageIds.check(manager, id.data)[1]) kept[manager] = id.data;
    }
    return kept;
  }

  private idsFit(
    ids: Partial<Record<PackageManager, string | undefined>>,
    listed: Readonly<Partial<Record<PackageManager, string>>> | undefined,
  ): boolean {
    return PACKAGE_MANAGERS.every((manager) => {
      const id = ids[manager];
      if (id === undefined) return true;
      if (this.packageIds.check(manager, id)[1]) return false;
      return listed === undefined || listed[manager] === id;
    });
  }

  private withoutGaps(
    ids: Partial<Record<PackageManager, string | undefined>>,
  ): Partial<Record<PackageManager, string>> {
    const kept: Partial<Record<PackageManager, string>> = {};
    for (const manager of PACKAGE_MANAGERS) {
      const id = ids[manager];
      if (id !== undefined) kept[manager] = id;
    }
    return kept;
  }
}
