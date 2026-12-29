import { CONNECTOR_KINDS, WRITE_POLICIES } from '@cubo/contract/kernel/Connectors';
import {
  ALL_CHECKS,
  MAX_PLAYBOOK_STEPS,
  MAX_SEND_BACKS,
  PLAYBOOK_FLOORS,
} from '@cubo/contract/kernel/Playbooks';
import {
  LIMIT_TARGETS,
  type LimitTarget,
  RULE_KINDS,
  type RuleKind,
} from '@cubo/contract/kernel/Rules';
import { RUN_MODES } from '@cubo/contract/kernel/RunMode';
import type { WorkshopKind, WorkshopPreferences } from '@cubo/contract/kernel/Workshops';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { MAX_CONNECTOR_ADDRESS, MAX_CONNECTOR_NAME } from './ConnectorRules';
import { InvalidRuleFailure } from './InvalidRuleFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type PermissionDecision, PermissionPolicy } from './PermissionPolicy';
import {
  DEFAULT_SEND_BACKS,
  MAX_PLAYBOOK_DESCRIPTION,
  MAX_PLAYBOOK_GATE,
  MAX_PLAYBOOK_ID,
  MAX_PLAYBOOK_TITLE,
} from './Playbook';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from './SkillFiles';
import type { NamedFiles, PermissionRequest } from './Task';
import { DRAFT_FILES, type RuleDraft } from './Workshop';

/** The words of a list as prose: `a, b or c`. */
/** The kinds a workshop drafts: a rule written as a sentence is not drafted as a RULE.md. */
const DRAFTED_KINDS = RULE_KINDS.filter(
  (kind): kind is Exclude<RuleKind, 'sentence' | 'exact'> =>
    kind !== 'sentence' && kind !== 'exact',
);
type DraftedKind = (typeof DRAFTED_KINDS)[number];

const either = (words: readonly string[]) => words.join(', ').replace(/, (?=[^,]*$)/, ' or ');

/** How a connection or a harness keeps its secrets out of the draft. */
const NO_SECRETS =
  'Never write a token, key, password or variable value. Name it; the user types it when they save.';

const FORMATS: Readonly<Record<WorkshopKind, string>> = {
  agentType: [
    'An agent type is an AGENT.md: frontmatter between two `---` lines, then the persona its people are given (Markdown).',
    'Frontmatter keys, one per line, `key: value`:',
    '- title (required, at most 40 characters), description (one line)',
    '- harness: the id of the harness its people run on; run-mode: manual, plan, streamlined or yolo (required)',
    '- model (optional), skills (comma-separated skill ids), tools (comma-separated: terminal, web, browser; or none)',
    '- may-write and may-run: true or false (default true); recurrent: true when its work repeats',
    'No other keys are allowed.',
  ].join('\n'),
  skill: [
    'A skill is a SKILL.md: frontmatter between two `---` lines, then its instructions (Markdown).',
    'Frontmatter keys: name (its id: lower-case letters, digits and single hyphens, at most 64 characters), description',
    '(what it does and when to use it, at most 1024 characters) and, if the user may run it by name, user-invocable: true.',
  ].join('\n'),
  rule: [
    'A guard rail is a RULE.md: frontmatter between two `---` lines, then its text.',
    'Frontmatter keys: kind (limit, check, instruction or allow), title (at most 80 characters) and, for a limit or an',
    'allow, limit-on (path or command).',
    'The text is: for an instruction, what every matching task must do; for a check, the command that must pass; for a',
    'limit, the glob pattern of the path or command it stops (`*` matches anything); for an allow, the title of the',
    'request it lets through, exactly as its card shows it, upper and lower case and spacing included (`*` matches only',
    'itself).',
  ].join('\n'),
  playbook: [
    'A playbook is a PLAYBOOK.md: the way a task is worked, step by step. Frontmatter between two `---` lines, then',
    `one \`## <step title>\` section per step, at least 1 and at most ${MAX_PLAYBOOK_STEPS} steps.`,
    'Frontmatter keys:',
    `- name (its id: lower-case letters, digits and single hyphens, at most ${MAX_PLAYBOOK_ID} characters)`,
    `- title (at most ${MAX_PLAYBOOK_TITLE} characters) and description (what it is for, at most ${MAX_PLAYBOOK_DESCRIPTION} characters)`,
    `- floors: the floors it is for, one of ${either(PLAYBOOK_FLOORS)}`,
    `- send-back: how many times a failing gate sends work back before it comes to the user, from 0 to ${MAX_SEND_BACKS} (default ${DEFAULT_SEND_BACKS})`,
    `Each step: a title of at most ${MAX_PLAYBOOK_TITLE} characters, then these lines, then what the step's people must do:`,
    '- Who: the id of the agent type whose people do it, or `you` for the user. The first step is for an agent type.',
    `- Gate: (optional) what must pass to move on: the title of a check from the floor's rules (at most ${MAX_PLAYBOOK_GATE}`,
    `  characters), or \`${ALL_CHECKS}\` for every check.`,
  ].join('\n'),
  connection: [
    'A connection is a CONNECTION.md: how the office reaches an MCP server or an API for its people. Only frontmatter',
    'between two `---` lines, one `key: value` per line; anything after it is notes the office ignores.',
    `- name (at most ${MAX_CONNECTOR_NAME} characters)`,
    `- kind: ${either(CONNECTOR_KINDS)} (mcpStdio is an MCP server the office starts with a command; mcpHttp`,
    '  an MCP server at a URL; openapi a REST API from its OpenAPI description; graphql a GraphQL API)',
    `- address (at most ${MAX_CONNECTOR_ADDRESS} characters): the command line for mcpStdio, else the http or https URL`,
    "- sign-in: none, bearer, header <Header-Name> (a header of the API's own) or env <VARIABLE>",
    '  (a variable the server the office starts reads). A server the office starts signs in with env or none; anything',
    '  else with bearer or header.',
    `- writes: ${either(WRITE_POLICIES)} (off refuses an operation that changes something; ask waits for the user's OK)`,
    '- agent-types (optional): the comma-separated ids of the agent types that may use it; left out, every type.',
    NO_SECRETS,
  ].join('\n'),
  harness: [
    'A harness is a HARNESS.md: how the office starts an agent that speaks the Agent Client Protocol (ACP).',
    'Frontmatter between two `---` lines: name, description (one line) and command (the program that starts the agent).',
    'Then these sections, each optional, one item per line:',
    "- `## Args`: the command's arguments, one per line, written as they are (no quotes).",
    '- `## Environment`: the names of the variables the agent starts with, one per line (letters, digits, underscores).',
    `- \`## Modes\`: \`<run mode>: <the agent's mode id>\`, with a run mode of ${either(RUN_MODES)}.`,
    NO_SECRETS,
  ].join('\n'),
};

/** What the agent's first sentence calls the thing it writes. */
const NOUNS: Readonly<Record<WorkshopKind, string>> = {
  agentType: 'an agent type',
  skill: 'a skill',
  rule: 'a guard rail',
  playbook: 'a playbook',
  connection: 'a connection',
  harness: 'a harness',
};

/** Who answers in a workshop, what it may write, and the rule drafts it reads back. */
@Injectable()
export class WorkshopRules {
  constructor(
    private readonly permissionPolicy: PermissionPolicy,
    private readonly skillFiles: SkillFiles,
  ) {}

  /**
   * The workshop agent's instructions: what it writes, in which format, and how to work with the user; `context` is what
   * else it must know to write it (for a playbook, the agent types it may name).
   */
  workshopPersona(kind: WorkshopKind, base?: string, context?: string): string {
    const file = DRAFT_FILES[kind];
    return [
      `You help the user write ${NOUNS[kind]} for their office of coding agents.`,
      `Write it as the file ${file} in your working folder, and nothing else: no other files, no commands.`,
      base
        ? `The folder's ${file} holds the current version. Change it as the user asks and keep the rest as it is.`
        : `Start ${file} as soon as you know enough, and keep it up to date as you talk.`,
      'Ask short questions, one at a time, when you need a choice from the user; offer the options you see.',
      'The office shows the user what you wrote after each of your turns, and they save it from there.',
      '',
      FORMATS[kind],
      ...(context ? ['', context] : []),
    ].join('\n');
  }

  /**
   * One line for the agent's first prompt: the settings the user chose, as AGENT.md keys. Nothing when they chose none.
   */
  preferencesNote(preferences: WorkshopPreferences): string | undefined {
    const chosen = [
      ['run-mode', preferences.defaultRunMode],
      ['model', preferences.model],
      ['effort', preferences.effort],
      ['tools', preferences.tools && this.listed(preferences.tools)],
      ['skills', preferences.skills && this.listed(preferences.skills)],
      ['recurrent', preferences.recurrent],
      ['may-write', preferences.mayWrite],
      ['may-run', preferences.mayRun],
    ].flatMap(([key, value]) => (value === undefined ? [] : [`${key}: ${value}`]));
    if (chosen.length === 0) return undefined;
    return `The user chose these settings; keep them in the AGENT.md frontmatter unless asked to change them: ${chosen.join('; ')}.`;
  }

  /** The title a workshop shows: the draft's own once it has one. */
  workshopTitle(kind: WorkshopKind, draft: string | undefined, fallback: string): string {
    const fields = draft?.startsWith('---')
      ? this.skillFiles.frontmatter(draft.split('\n').slice(1))
      : undefined;
    const named =
      kind === 'agentType' || kind === 'playbook' || kind === 'rule'
        ? fields?.get('title')
        : fields?.get('name');
    return named?.trim() ? named.trim().slice(0, 80) : fallback;
  }

  private listed(words: readonly string[]) {
    return words.length > 0 ? words.join(', ') : 'none';
  }

  private isSeparator(char: string) {
    return char === '/' || char === '\\';
  }

  /** The path is the folder or inside it, written plainly (no `.` or `..` parts). */
  isInside(path: string, folder: string): boolean {
    if (path.split(/[/\\]/).some((part) => part === '.' || part === '..')) return false;
    return (
      path === folder || (path.startsWith(folder) && this.isSeparator(path.charAt(folder.length)))
    );
  }

  /** Whether a path names the workshop's draft: by its name, or by its whole path in the folder. */
  private isDraft(path: string, folder: string, kind: WorkshopKind): boolean {
    const draft = DRAFT_FILES[kind];
    if (path === draft || path === `./${draft}`) return true;
    return this.isInside(path, folder) && path.slice(folder.length + 1) === draft;
  }

  /** Whether everything a request names may be written: its draft alone, and never by a move. */
  private namesOnlyDraft(
    request: Pick<PermissionRequest, 'toolKind' | 'paths'> & NamedFiles,
    folder: string,
    kind: WorkshopKind,
  ): boolean {
    const named = [...(request.paths ?? []), ...(request.destinations ?? [])];
    return request.toolKind !== 'move' && named.every((path) => this.isDraft(path, folder, kind));
  }

  /** Whether part of a request was not read and nothing that was read is a reason to refuse it. */
  unreadOnly(
    request: Pick<PermissionRequest, 'toolKind' | 'paths' | 'partlyUnread'> & NamedFiles,
    folder: string,
    kind: WorkshopKind,
  ): boolean {
    return request.partlyUnread === true && this.namesOnlyDraft(request, folder, kind);
  }

  /**
   * A workshop agent's answer to a request: reading and searching go ahead, and so does writing its draft file;
   * anything else, or a write part of which was not read, is refused, so it changes nothing of the office or the user's
   * work.
   */
  workshopDecision(
    request: Pick<PermissionRequest, 'toolKind' | 'options' | 'paths' | 'partlyUnread'> &
      NamedFiles,
    folder: string,
    kind: WorkshopKind,
  ): PermissionDecision {
    // Nobody is there to choose between two ways of allowing once.
    if (request.options.filter((option) => option.kind === 'allow_once').length > 1) {
      return this.permissionPolicy.readOnlyDecision({ options: request.options });
    }
    const drafting = (request.paths?.length ?? 0) > 0 && this.namesOnlyDraft(request, folder, kind);
    if (!this.writes(request) || request.partlyUnread || request.unlocated || !drafting) {
      return this.permissionPolicy.readOnlyDecision(request);
    }
    return this.permissionPolicy.readOnlyDecision({ ...request, toolKind: 'read' });
  }

  /** Whether a request to write was answered with anything but an allow, so the file it was for stays as it was. */
  refusedWrite(
    request: Pick<PermissionRequest, 'toolKind' | 'options'>,
    decision: PermissionDecision,
  ): boolean {
    const allowed =
      decision.outcome === 'selected' &&
      request.options.some(
        (option) => option.id === decision.optionId && option.kind === 'allow_once',
      );
    return this.writes(request) && !allowed;
  }

  private writes({ toolKind }: Pick<PermissionRequest, 'toolKind'>): boolean {
    return toolKind === 'edit' || toolKind === 'delete' || toolKind === 'move';
  }

  private isRuleKind(value: string): value is DraftedKind {
    return DRAFTED_KINDS.some((kind) => kind === value);
  }

  private isLimitTarget(value: string): value is LimitTarget {
    return LIMIT_TARGETS.some((target) => target === value);
  }

  /** Reads a RULE.md; the office checks the rest (lengths, patterns) when it saves it. */
  parseRuleDraft(text: string): Result<RuleDraft, InvalidRuleFailure> {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const end = lines.indexOf('---', 1);
    if (lines[0] !== '---' || end < 0) {
      return Fail(
        new InvalidRuleFailure('A RULE.md starts with frontmatter between two --- lines.'),
      );
    }
    const fields = this.skillFiles.frontmatter(lines.slice(1, end));
    const kind = fields.get('kind') ?? '';
    if (!this.isRuleKind(kind))
      return Fail(new InvalidRuleFailure(`kind is one of ${DRAFTED_KINDS.join(', ')}.`));
    const title = fields.get('title') ?? '';
    const body = lines
      .slice(end + 1)
      .join('\n')
      .trim();
    if (kind !== 'limit' && kind !== 'allow') return Ok({ kind, title, text: body });
    const limitOn = fields.get('limit-on') ?? '';
    if (!this.isLimitTarget(limitOn)) {
      return Fail(
        new InvalidRuleFailure(`A ${kind} needs limit-on: ${LIMIT_TARGETS.join(' or ')}.`),
      );
    }
    return Ok({ kind, title, text: body, limitOn });
  }
}
