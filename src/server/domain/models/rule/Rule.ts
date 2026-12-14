import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { LimitTarget, RuleKind } from '#shared/kernel/Rules';

import type { PermissionRequest } from '../task/Task';
import { InvalidRuleFailure } from './failures/InvalidRuleFailure';

/** Who proposed a rule that is not yours: a person, from one of their tasks. */
export type RuleProposer = { readonly name: string; readonly taskId?: string };

/**
 * How work must be done. A limit is enforced (the office refuses a matching edit or command before anyone sees it); a check
 * gates a step (a command that must pass before a review packet); an instruction guides every matching task. Each applies
 * by scope: the whole office, one floor, or one agent type (on one floor, or everywhere).
 */
export type Rule = {
  readonly id: string;
  readonly kind: RuleKind;
  readonly title: string;
  /** The instruction; the limit's pattern; the check's command. */
  readonly text: string;
  /** What a limit stops. */
  readonly limitOn?: LimitTarget;
  /** Left out: every floor. */
  readonly floorId?: string;
  /** Left out: every agent type. */
  readonly agentTypeId?: string;
  /** Left out: you. */
  readonly proposedBy?: RuleProposer;
  /** Proposed and waiting for your OK; it does nothing until then. */
  readonly suggested?: boolean;
  /** Switched off; it does nothing. */
  readonly off?: boolean;
  readonly builtIn: boolean;
  readonly createdAt: string;
};

export const MAX_RULES = 300;
const MAX_TITLE = 80;
const MAX_TEXT: Readonly<Record<RuleKind, number>> = { limit: 400, check: 1000, instruction: 4000, allow: 400 };

/** The rules every office starts with. Their text is fixed; each can be switched off. */
export const BUILT_IN_RULES: readonly Rule[] = [
  {
    id: 'builtin:force-push',
    kind: 'limit',
    limitOn: 'command',
    title: 'Never force-push',
    text: 'git push*--force',
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin:force-push-short',
    kind: 'limit',
    limitOn: 'command',
    title: 'Never force-push (short flag)',
    text: 'git push* -f',
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin:wipe',
    kind: 'limit',
    limitOn: 'command',
    title: 'Never delete folder trees',
    text: 'rm -rf',
    off: true,
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin:parallelize',
    kind: 'instruction',
    title: 'Parallelize with specialised colleagues',
    text: 'When part of the task fits another agent type better (an analyst, a tester, a designer...), give that part to a colleague with the office tools and carry on with yours while they work, instead of doing everything yourself.',
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'builtin:integrations',
    kind: 'instruction',
    title: 'Use your harness’s integrations and MCP tools',
    text: 'Use what your harness and its MCP servers offer (issue trackers, repositories, documentation, browsers) to find out what you need, instead of guessing or asking the user for what you can look up yourself.',
    builtIn: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export const isBuiltInRule = (ruleId: string): boolean => BUILT_IN_RULES.some((rule) => rule.id === ruleId);

/** A rule's title and text, trimmed and within their limits; a limit says what it stops. */
export function ruleText(input: {
  readonly kind: RuleKind;
  readonly title: string;
  readonly text: string;
  readonly limitOn?: LimitTarget;
}): Result<{ readonly title: string; readonly text: string }, InvalidRuleFailure> {
  const title = input.title.trim();
  const text = input.text.trim();
  const max = MAX_TEXT[input.kind];
  if (title.length === 0 || title.length > MAX_TITLE) {
    return Fail(new InvalidRuleFailure(`A rule's title has 1 to ${MAX_TITLE} characters.`));
  }
  if (text.length === 0 || text.length > max) {
    return Fail(new InvalidRuleFailure(`This rule's text has 1 to ${max} characters.`));
  }
  if (input.kind === 'limit' && !input.limitOn) {
    return Fail(new InvalidRuleFailure('A limit says whether it stops edits to paths or commands.'));
  }
  return Ok({ title, text });
}

/** Where a rule is asked to apply: a task's floor and agent type. */
export type RulePlace = { readonly floorId: string; readonly agentTypeId: string };

/** Whether a rule does something there: it is on, not waiting for your OK, and its scope covers the place. */
export function appliesTo(rule: Rule, place: RulePlace): boolean {
  if (rule.off || rule.suggested) return false;
  if (rule.floorId !== undefined && rule.floorId !== place.floorId) return false;
  return rule.agentTypeId === undefined || rule.agentTypeId === place.agentTypeId;
}

const EDIT_KINDS = ['edit', 'delete', 'move'];

/**
 * The limit a request breaks, if any: an edit, delete or move of a path that matches a path limit (relative to the task's
 * folder, or as written when it lies outside it), or a command that matches a command limit.
 */
export function brokenLimit(
  rules: readonly Rule[],
  request: Pick<PermissionRequest, 'toolKind' | 'title' | 'detail' | 'paths'>,
  root: string,
): Rule | undefined {
  const limits = rules.filter((rule) => rule.kind === 'limit');
  const kind = request.toolKind;
  if (kind !== undefined && EDIT_KINDS.includes(kind)) {
    const paths = (request.paths ?? []).map((path) => relativeTo(root, path));
    return limits.find((rule) => rule.limitOn === 'path' && paths.some((path) => globPattern(rule.text).test(path)));
  }
  if (kind === 'execute') {
    const command = `${request.title}\n${request.detail ?? ''}`.replace(/\s+/g, ' ');
    return limits.find((rule) => rule.limitOn === 'command' && commandPattern(rule.text).test(command));
  }
  return undefined;
}

/** A request's words, the same whatever its case and spacing: what an allow rule holds. */
export function requestWords(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The allow rule that covers a request: you allowed the very same request for good. */
export function allowedBy(rules: readonly Rule[], request: Pick<PermissionRequest, 'title'>): Rule | undefined {
  const words = requestWords(request.title);
  return rules.find((rule) => rule.kind === 'allow' && requestWords(rule.text) === words);
}

/** The block of rules a task's every prompt starts with: the limits it cannot break and the instructions it follows. */
export function rulesBlock(rules: readonly Pick<Rule, 'kind' | 'title' | 'text' | 'limitOn'>[]): string {
  const limits = rules.filter((rule) => rule.kind === 'limit');
  const instructions = rules.filter((rule) => rule.kind === 'instruction');
  const blocks: string[] = [];
  if (limits.length > 0) {
    const lines = limits.map(
      (rule) => `- ${rule.title}: ${rule.limitOn === 'path' ? 'no edits to' : 'no commands matching'} ${rule.text}`,
    );
    blocks.push(`[Limits: the office denies these]\n${lines.join('\n')}`);
  }
  if (instructions.length > 0) {
    const lines = instructions.map((rule) => `- ${rule.title}: ${rule.text.replace(/\s*\n\s*/g, ' ')}`);
    blocks.push(`[Rules: follow these in everything you do]\n${lines.join('\n')}`);
  }
  return blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n\n`;
}

function relativeTo(root: string, path: string): string {
  const slashed = path.replace(/\\/g, '/');
  const base = root.replace(/\\/g, '/').replace(/\/+$/, '');
  return slashed.startsWith(`${base}/`) ? slashed.slice(base.length + 1) : slashed;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.+^${}()|[\]\\]/g, '\\$&');
}

/** A path pattern: `**` any folders, `*` within one name, `?` one character; it matches the whole path. */
export function globPattern(pattern: string): RegExp {
  const slashed = pattern.trim().replace(/\\/g, '/').replace(/^\.\//, '');
  const source = slashed
    .split('**')
    .map((part) =>
      part
        .split('*')
        .map((piece) => escapeRegExp(piece).replace(/\?/g, '[^/]'))
        .join('[^/]*'),
    )
    .join('.*');
  return new RegExp(`^${source}$`, 'i');
}

/** A command pattern: `*` stands for anything; it matches anywhere in the command, whatever the case and spacing. */
export function commandPattern(pattern: string): RegExp {
  const source = pattern
    .trim()
    .replace(/\s+/g, ' ')
    .split('*')
    .map((piece) => escapeRegExp(piece).replace(/\?/g, '\\?'))
    .join('.*');
  return new RegExp(source, 'i');
}
