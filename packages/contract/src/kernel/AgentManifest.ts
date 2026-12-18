import type { OfficeToolName } from './OfficeTools';
import type { RunMode } from './RunMode';

/** What an agent type's manifest holds: everything about the type but who it is. */
export type AgentManifestFields = {
  readonly title: string;
  readonly description: string;
  readonly instructions: string;
  /** Left out, any harness: the office's own. */
  readonly harnessId?: string;
  readonly defaultRunMode: RunMode;
  readonly model?: string;
  /** How hard its people think: an effort level of their model; left out, the harness's own. */
  readonly effort?: string;
  readonly tools?: readonly OfficeToolName[];
  readonly skills?: readonly string[];
  readonly recurrent?: boolean;
  readonly mayWrite?: boolean;
  readonly mayRun?: boolean;
};

/** The frontmatter keys of an AGENT.md, in the order they are written. */
export const MANIFEST_KEYS = [
  'title',
  'description',
  'harness',
  'run-mode',
  'model',
  'effort',
  'skills',
  'tools',
  'may-write',
  'may-run',
  'recurrent',
] as const;
