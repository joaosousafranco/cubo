import type { LimitTarget, RuleKind, SentenceOutcome } from '@cubo/contract/kernel/Rules';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidRuleFailure } from './InvalidRuleFailure';
import { BUILT_IN_RULES, type Rule, type RulePlace } from './Rule';
import type { PermissionRequest } from './Task';

const MAX_TITLE = 80;
/** A shorter sentence says too little for a reviewer to judge a request by. */
const MIN_SENTENCE = 10;

const MAX_TEXT: Readonly<Record<RuleKind, number>> = {
  limit: 400,
  check: 1000,
  instruction: 4000,
  allow: 400,
  sentence: 400,
};

const EDIT_KINDS = ['edit', 'delete', 'move'];

/** Which of the floor's rules apply to a request, what they allow, and the block a prompt carries. */
@Injectable()
export class RuleMatching {
  isBuiltInRule(ruleId: string): boolean {
    return BUILT_IN_RULES.some((rule) => rule.id === ruleId);
  }

  /** The title of a sentence rule given none: the sentence on one line, cut to a title's length. */
  sentenceTitle(sentence: string): string {
    const line = sentence.trim().replace(/\s+/g, ' ');
    if (line.length <= MAX_TITLE) return line;
    // Never half of a character written as two code units.
    return `${line.slice(0, MAX_TITLE - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;
  }

  /**
   * A rule's title and text, trimmed and within their limits; a limit says what it stops, a sentence rule what it does.
   */
  ruleText(input: {
    readonly kind: RuleKind;
    readonly title: string;
    readonly text: string;
    readonly limitOn?: LimitTarget;
    readonly outcome?: SentenceOutcome;
  }): Result<{ readonly title: string; readonly text: string }, InvalidRuleFailure> {
    const sentence = input.kind === 'sentence';
    const text = input.text.trim();
    const title = input.title.trim() || (sentence ? this.sentenceTitle(text) : '');
    const max = MAX_TEXT[input.kind];
    if (sentence && text.length < MIN_SENTENCE) {
      return Fail(new InvalidRuleFailure('Write the rule as a full sentence.'));
    }
    if (sentence && text.length > max) {
      return Fail(
        new InvalidRuleFailure(`A rule in your own words has at most ${max} characters.`),
      );
    }
    if (title.length === 0 || title.length > MAX_TITLE) {
      return Fail(new InvalidRuleFailure(`A rule's title has 1 to ${MAX_TITLE} characters.`));
    }
    if (text.length === 0 || text.length > max) {
      return Fail(new InvalidRuleFailure(`This rule's text has 1 to ${max} characters.`));
    }
    if (input.kind === 'limit' && !input.limitOn) {
      return Fail(
        new InvalidRuleFailure('A limit says whether it stops edits to paths or commands.'),
      );
    }
    if (sentence && !input.outcome) {
      return Fail(
        new InvalidRuleFailure('A rule in your own words says what happens: block or ask.'),
      );
    }
    if (!sentence && input.outcome) {
      return Fail(new InvalidRuleFailure('Only a rule in your own words has an outcome.'));
    }
    return Ok({ title, text });
  }

  /** Whether a rule does something there: it is on, not waiting for your OK, and its scope covers the place. */
  appliesTo(rule: Rule, place: RulePlace): boolean {
    if (rule.off || rule.suggested) return false;
    if (rule.floorId !== undefined && rule.floorId !== place.floorId) return false;
    return rule.agentTypeId === undefined || rule.agentTypeId === place.agentTypeId;
  }

  /**
   * The limit a request breaks, if any: an edit, delete or move of a path that matches a path limit (relative to the task's
   * folder, or as written when it lies outside it), or a command that matches a command limit.
   */
  brokenLimit(
    rules: readonly Rule[],
    request: Pick<PermissionRequest, 'toolKind' | 'title' | 'detail' | 'paths'>,
    root: string,
  ): Rule | undefined {
    const limits = rules.filter((rule) => rule.kind === 'limit');
    const kind = request.toolKind;
    if (kind !== undefined && EDIT_KINDS.includes(kind)) {
      const paths = (request.paths ?? []).map((path) => this.relativeTo(root, path));
      return limits.find(
        (rule) =>
          rule.limitOn === 'path' && paths.some((path) => this.globPattern(rule.text).test(path)),
      );
    }
    if (kind === 'execute') {
      const command = `${request.title}\n${request.detail ?? ''}`.replace(/\s+/g, ' ');
      return limits.find(
        (rule) => rule.limitOn === 'command' && this.commandPattern(rule.text).test(command),
      );
    }
    return undefined;
  }

  /** A request's words, the same whatever its case and spacing: what an allow rule holds. */
  requestWords(title: string): string {
    return title.trim().replace(/\s+/g, ' ').toLowerCase();
  }

  /** The allow rule that covers a request: you allowed the very same request for good. */
  allowedBy(rules: readonly Rule[], request: Pick<PermissionRequest, 'title'>): Rule | undefined {
    const words = this.requestWords(request.title);
    return rules.find((rule) => rule.kind === 'allow' && this.requestWords(rule.text) === words);
  }

  /** The block of rules a task's every prompt starts with: the limits it cannot break and the instructions it follows. */
  rulesBlock(rules: readonly Pick<Rule, 'kind' | 'title' | 'text' | 'limitOn'>[]): string {
    const limits = rules.filter((rule) => rule.kind === 'limit');
    const instructions = rules.filter((rule) => rule.kind === 'instruction');
    const blocks: string[] = [];
    if (limits.length > 0) {
      const lines = limits.map(
        (rule) =>
          `- ${rule.title}: ${rule.limitOn === 'path' ? 'no edits to' : 'no commands matching'} ${rule.text}`,
      );
      blocks.push(`[Limits: the office denies these]\n${lines.join('\n')}`);
    }
    if (instructions.length > 0) {
      const lines = instructions.map(
        (rule) => `- ${rule.title}: ${rule.text.replace(/\s*\n\s*/g, ' ')}`,
      );
      blocks.push(`[Rules: follow these in everything you do]\n${lines.join('\n')}`);
    }
    return blocks.length === 0 ? '' : `${blocks.join('\n\n')}\n\n`;
  }

  private relativeTo(root: string, path: string): string {
    const slashed = path.replace(/\\/g, '/');
    const base = root.replace(/\\/g, '/').replace(/\/+$/, '');
    return slashed.startsWith(`${base}/`) ? slashed.slice(base.length + 1) : slashed;
  }

  private escapeRegExp(text: string): string {
    return text.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }

  /** A path pattern: `**` any folders, `*` within one name, `?` one character; it matches the whole path. */
  globPattern(pattern: string): RegExp {
    const slashed = pattern.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    const source = slashed
      .split('**')
      .map((part) =>
        part
          .split('*')
          .map((piece) => this.escapeRegExp(piece).replace(/\?/g, '[^/]'))
          .join('[^/]*'),
      )
      .join('.*');
    return new RegExp(`^${source}$`, 'i');
  }

  /**
   * A command pattern: `*` stands for anything; it matches anywhere in the command, whatever the case and spacing. A
   * pattern that starts with a word character starts at a word boundary, so `sudo` stops `/usr/bin/sudo ls` and
   * `$(sudo ls)` but not `cat visudo.txt`.
   */
  commandPattern(pattern: string): RegExp {
    const source = pattern
      .trim()
      .replace(/\s+/g, ' ')
      .split('*')
      .map((piece) => this.escapeRegExp(piece).replace(/\?/g, '\\?'))
      .join('.*');
    const boundary = /^\w/.test(source) ? '(?<![A-Za-z0-9_])' : '';
    return new RegExp(`${boundary}${source}`, 'i');
  }
}
