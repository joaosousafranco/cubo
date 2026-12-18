import {
  LIMIT_TARGETS,
  type LimitTarget,
  RULE_KINDS,
  type RuleKind,
} from '@cubo/contract/kernel/Rules';
import type { WorkshopKind } from '@cubo/contract/kernel/Workshops';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidRuleFailure } from './InvalidRuleFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type PermissionDecision, PermissionPolicy } from './PermissionPolicy';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from './SkillFiles';
import type { PermissionRequest } from './Task';
import { DRAFT_FILES, type RuleDraft } from './Workshop';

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
    'limit or an allow, the glob pattern of the path or command it stops or allows (`*` matches anything).',
  ].join('\n'),
};

/** Who answers in a workshop, what it may write, and the rule drafts it reads back. */
@Injectable()
export class WorkshopRules {
  constructor(
    private readonly permissionPolicy: PermissionPolicy,
    private readonly skillFiles: SkillFiles,
  ) {}

  /** The workshop agent's instructions: what it writes, in which format, and how to work with the user. */
  workshopPersona(kind: WorkshopKind, base?: string): string {
    const file = DRAFT_FILES[kind];
    return [
      `You help the user write ${kind === 'agentType' ? 'an agent type' : kind === 'skill' ? 'a skill' : 'a guard rail'} for their office of coding agents.`,
      `Write it as the file ${file} in your working folder, and nothing else: no other files, no commands.`,
      base
        ? `The folder's ${file} holds the current version. Change it as the user asks and keep the rest as it is.`
        : `Start ${file} as soon as you know enough, and keep it up to date as you talk.`,
      'Ask short questions, one at a time, when you need a choice from the user; offer the options you see.',
      'The office shows the user what you wrote after each of your turns, and they save it from there.',
      '',
      FORMATS[kind],
    ].join('\n');
  }

  /** The title a workshop shows: the draft's own once it has one. */
  workshopTitle(kind: WorkshopKind, draft: string | undefined, fallback: string): string {
    const fields = draft?.startsWith('---')
      ? this.skillFiles.frontmatter(draft.split('\n').slice(1))
      : undefined;
    const named = kind === 'skill' ? fields?.get('name') : fields?.get('title');
    return named?.trim() ? named.trim().slice(0, 80) : fallback;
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

  /**
   * A workshop agent's answer to a request: reading and searching go ahead, and so does writing inside its own folder;
   * anything else is refused, so it changes nothing of the office or the user's work.
   */
  workshopDecision(
    request: Pick<PermissionRequest, 'toolKind' | 'options' | 'paths'>,
    folder: string,
  ): PermissionDecision {
    const writes =
      request.toolKind === 'edit' || request.toolKind === 'delete' || request.toolKind === 'move';
    const paths = request.paths ?? [];
    if (!writes || paths.length === 0 || !paths.every((path) => this.isInside(path, folder))) {
      return this.permissionPolicy.readOnlyDecision(request);
    }
    return this.permissionPolicy.readOnlyDecision({ ...request, toolKind: 'read' });
  }

  private isRuleKind(value: string): value is RuleKind {
    return RULE_KINDS.some((kind) => kind === value);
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
      return Fail(new InvalidRuleFailure(`kind is one of ${RULE_KINDS.join(', ')}.`));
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
