import type { LimitTarget, RuleKind, SentenceOutcome } from '@cubo/contract/kernel/Rules';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { HostPlatform } from '../ports/HostPlatform';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CommandLine } from './CommandLine';
import { CommandPattern } from './CommandPattern';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CommandReadings } from './CommandReadings';
import { InvalidRuleFailure } from './InvalidRuleFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RequestKinds } from './RequestKinds';
import type { ReviewInput } from './ReviewInput';
import { BUILT_IN_RULES, type Rule, type RulePlace } from './Rule';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RuleReviewing } from './RuleReviewing';
import type { CommandWords, NamedFiles, PermissionRequest, Reported } from './Task';

const MAX_TITLE = 80;
/** A shorter sentence says too little for a reviewer to judge a request by. */
const MIN_SENTENCE = 10;

const MAX_TEXT: Readonly<Record<RuleKind, number>> = {
  limit: 400,
  check: 1000,
  instruction: 4000,
  allow: 400,
  exact: 400,
  sentence: 400,
};

const EDIT_KINDS = ['edit', 'delete', 'move'];

/** Where a path limit reads a request's files: on which system, and under which second folder, if any. */
export type LimitPlace = { readonly host?: HostPlatform; readonly otherRoot?: string };

/** A pattern that names one of these speaks of how commands are joined, so it sees the whole line. */
const JOINING = /[|;&<>()$`]/;

/** A harness may tell its agent that the user refused. */
const OFFICE_REFUSED =
  'If one of these covers an edit or a command that is refused, the office may have refused it without asking anyone, even where your harness says the user did.';

/** What a request says it would run. */
type Running = Pick<PermissionRequest, 'title' | 'detail'> & CommandWords;

/** Which of the floor's rules apply to a request, what they allow, and the block a prompt carries. */
@Injectable()
export class RuleMatching {
  constructor(
    private readonly commandLine: CommandLine,
    private readonly commandReadings: CommandReadings,
    private readonly requestKinds: RequestKinds,
    private readonly ruleReviewing: RuleReviewing,
  ) {}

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
   * The limit a request breaks, if any: an edit, delete or move of a path, or a move to one, that matches a path limit
   * (relative to the task's folder when inside it, else to the second one given, or as written), or a command that matches
   * a command limit. A request of no particular kind, or that names none, is held to path limits too where its full text
   * gives more than which files. Command limits apply to every request that names its command, whatever its kind.
   */
  brokenLimit(
    rules: readonly Rule[],
    request: Pick<PermissionRequest, 'toolKind' | 'title' | 'detail' | 'paths'> &
      CommandWords &
      Pick<NamedFiles, 'destinations'> & { readonly reviewInput?: ReviewInput },
    root: string,
    { host, otherRoot }: LimitPlace = {},
  ): Rule | undefined {
    const limits = rules.filter((rule) => rule.kind === 'limit');
    const kind = request.toolKind;
    const changing =
      (kind === undefined || kind === 'other') &&
      request.reviewInput !== undefined &&
      this.ruleReviewing.holdsMoreThanPaths(request.reviewInput);
    if (changing || (kind !== undefined && EDIT_KINDS.includes(kind))) {
      const paths = [...(request.paths ?? []), ...(request.destinations ?? [])];
      const names = this.namesOf(root, otherRoot, paths, host);
      const edited = limits.find((rule) => {
        if (rule.limitOn !== 'path') return false;
        const pattern = this.globPattern(rule.text);
        return names.some((name) => pattern.test(name));
      });
      if (edited) return edited;
    }
    if (kind !== 'execute' && request.command === undefined) return undefined;
    const pieces = this.piecesOf(request);
    const readings = this.readingsOnce();
    return limits.find(
      (rule) => rule.limitOn === 'command' && this.stops(rule, request, pieces, readings),
    );
  }

  /** The readings of texts, each worked out the first time it is asked for: every limit reads the same ones. */
  private readingsOnce(): (text: string) => readonly string[] {
    const known = new Map<string, readonly string[]>();
    return (text) => {
      const reads = known.get(text) ?? this.commandReadings.of(text);
      known.set(text, reads);
      return reads;
    };
  }

  /** The command of a request read piece by piece; nothing where every limit must see it whole. */
  private piecesOf({ command, otherShell }: Running): readonly string[] | undefined {
    return command === undefined || otherShell ? undefined : this.commandLine.pieces(command);
  }

  /**
   * Whether a command limit stops a request. A built-in limit reads a plain command line piece by piece, without the
   * text that only says something; a limit you wrote, and any line that is not plain, is matched whole. Every other text
   * of the request is matched whole, on its own; a title that only names a search or a read, by your own limits alone.
   * A request that does not name its command is matched by its title and detail together.
   */
  private stops(
    rule: Rule,
    request: Running,
    pieces: readonly string[] | undefined,
    readings: (text: string) => readonly string[],
  ): boolean {
    const pattern = this.commandPattern(rule.text);
    const found = (text: string) => readings(text).some((read) => pattern.test(read));
    if ((request.commandContext ?? []).some(found)) return true;
    const { command, commandLabel } = request;
    if (!rule.builtIn && commandLabel !== undefined && found(commandLabel)) return true;
    if (command === undefined) return found(`${request.title}\n${request.detail ?? ''}`);
    const read = rule.builtIn && !JOINING.test(rule.text) ? pieces : undefined;
    return (read ?? [command]).some(found);
  }

  /**
   * The rule that lets a request go ahead: one made with "Always" for its very digest, or else one you typed for its
   * title, letter for letter. A typed rule never reads a title the request did not ask with. No rule approves a plan, or
   * a request part of which was not read.
   */
  allowedBy(
    rules: readonly Rule[],
    request: Pick<PermissionRequest, 'title' | 'toolKind' | 'partlyUnread'> & Reported,
    digest?: string,
  ): Rule | undefined {
    const { title, asAsked, partlyUnread } = request;
    if (partlyUnread || this.requestKinds.of(request) === 'switch_mode') return undefined;
    const asked = asAsked?.title ?? title;
    const exact = rules.find(
      (rule) => rule.kind === 'exact' && digest !== undefined && rule.digest === digest,
    );
    return (
      exact ??
      rules.find(
        (rule) =>
          rule.kind === 'allow' && rule.byTitle && rule.text === title && rule.text === asked,
      )
    );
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
      lines.push(OFFICE_REFUSED);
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

  /**
   * What a path limit reads for the paths a request names: each as written and as what it names, so `.` and `..` never
   * hide a file from its limit. One inside the task's own folder is read from there alone; any other from the second
   * folder too. Text is compared in one Unicode form, however it was typed.
   */
  private namesOf(
    root: string,
    otherRoot: string | undefined,
    paths: readonly string[],
    host: HostPlatform | undefined,
  ): readonly string[] {
    const windows = host?.isWindows() ?? false;
    const caseless = windows || (host?.isMac() ?? false);
    const folderOf = (given: string) => {
      const written = given.normalize();
      return { written, whole: this.resolved(written, written, windows) };
    };
    const own = folderOf(root);
    const other = otherRoot === undefined ? undefined : folderOf(otherRoot);
    return paths.flatMap((path) => {
      const given = path.normalize();
      const whole = this.resolved(own.whole, given, windows);
      const read = (folder: typeof own) => [
        ...this.relativeTo(folder.written, given, caseless),
        ...this.relativeTo(folder.whole, whole, caseless),
      ];
      if (other === undefined || this.isUnder(own.whole, whole, caseless)) return read(own);
      return [...read(own), ...read(other)];
    });
  }

  private isUnder(root: string, path: string, caseless: boolean): boolean {
    const prefix = `${root.replace(/\/+$/, '')}/`;
    return caseless ? path.toLowerCase().startsWith(prefix.toLowerCase()) : path.startsWith(prefix);
  }

  /**
   * The path from the folder, or as it is when it lies outside. Where the system takes a folder in another case for the
   * same one, a path under it that way is read both ways.
   */
  private relativeTo(root: string, path: string, caseless: boolean): readonly string[] {
    const slashed = path.replace(/\\/g, '/');
    const prefix = `${root.replace(/\\/g, '/').replace(/\/+$/, '')}/`;
    const rest = slashed.slice(prefix.length);
    if (slashed.startsWith(prefix)) return [rest];
    return caseless && slashed.toLowerCase().startsWith(prefix.toLowerCase())
      ? [rest, slashed]
      : [slashed];
  }

  /**
   * The whole path a path names, a relative one read from `root`, with its empty, `.` and `..` parts worked out. A `..`
   * never goes above where the path starts, nor above the share of a network path, which only Windows names with two
   * leading slashes.
   */
  private resolved(root: string, path: string, windows: boolean): string {
    const given = path.replace(/\\/g, '/');
    const whole = /^(?:\/|[A-Za-z]:)/.test(given) ? given : `${root.replace(/\\/g, '/')}/${given}`;
    // A network path starts with its host and share; a drive's path with the drive.
    const network = windows && /^\/*/.exec(whole)![0].length === 2;
    const start = network ? '//' : whole.startsWith('/') ? '/' : '';
    const kept = start === '//' ? 2 : /^[A-Za-z]:/.test(whole) ? 1 : 0;
    const parts: string[] = [];
    for (const part of whole.split('/')) {
      if (part === '..') parts.splice(Math.max(kept, parts.length - 1), 1);
      else if (part !== '' && part !== '.') parts.push(part);
    }
    return `${start}${parts.join('/')}`;
  }

  private escapeRegExp(text: string): string {
    return text.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * A path pattern: `**` any folders, `*` within one name, `?` one character; it matches the whole path. A pattern that
   * starts with `**` and a slash matches no folder too, so it holds a file at the top of the folder.
   */
  globPattern(pattern: string): RegExp {
    const slashed = pattern.normalize().trim().replace(/\\/g, '/').replace(/^\.\//, '');
    const source = slashed
      .split('**')
      .map((part) =>
        part
          .split('*')
          .map((piece) => this.escapeRegExp(piece).replace(/\?/g, '[^/]'))
          .join('[^/]*'),
      )
      .join('.*')
      .replace(/^\.\*\//, '(?:.*/)?');
    return new RegExp(`^${source}$`, 'is');
  }

  /**
   * A command pattern: `*` stands for anything; it matches anywhere in the command, whatever the case and spacing. A
   * pattern that starts with a word character starts at a word boundary, so `sudo` stops `/usr/bin/sudo ls` and
   * `$(sudo ls)` but not `cat visudo.txt`.
   */
  commandPattern(pattern: string): CommandPattern {
    const [first = '', ...rest] = pattern
      .trim()
      .replace(/\s+/g, ' ')
      .split('*')
      .map((piece) => this.escapeRegExp(piece).replace(/\?/g, '\\?'));
    const boundary = /^\w/.test(first) ? '(?<![A-Za-z0-9_])' : '';
    return new CommandPattern([`${boundary}${first}`, ...rest]);
  }
}
