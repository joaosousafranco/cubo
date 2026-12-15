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

const quoted = (value: string) =>
  /^[\w .,()/-]*$/.test(value) && value.trim() === value ? value : JSON.stringify(value);

/**
 * An agent type as an AGENT.md: its fields as frontmatter, then the persona its people are given. Lists are written
 * comma-separated; a field left out means the default, and a type on any harness has no harness line.
 */
export function manifestOf(type: AgentManifestFields): string {
  const lines: [string, string | undefined][] = [
    ['title', quoted(type.title)],
    ['description', type.description ? quoted(type.description) : undefined],
    ['harness', type.harnessId],
    ['run-mode', type.defaultRunMode],
    ['model', type.model],
    ['effort', type.effort],
    ['skills', type.skills?.length ? type.skills.join(', ') : undefined],
    ['tools', type.tools ? type.tools.join(', ') || 'none' : undefined],
    ['may-write', type.mayWrite === false ? 'false' : undefined],
    ['may-run', type.mayRun === false ? 'false' : undefined],
    ['recurrent', type.recurrent ? 'true' : undefined],
  ];
  const front = lines.flatMap(([key, value]) => (value === undefined ? [] : [`${key}: ${value}`]));
  return ['---', ...front, '---', '', type.instructions.trim(), ''].join('\n');
}
