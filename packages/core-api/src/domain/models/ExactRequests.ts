import { createHmac } from 'node:crypto';

import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ProposalKey } from '../ports/ProposalKey';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PayloadSecrets } from './PayloadSecrets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RequestKinds } from './RequestKinds';
import type { ReviewInput } from './ReviewInput';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RuleReviewing } from './RuleReviewing';
import { DESCRIPTION_KEYS, TIMEOUT_KEYS } from './RuleReviewPolicy';
import type { NamedFiles, PermissionRequest, Reported } from './Task';

/** A rule's title, at its longest. */
const SHOWN_TITLE = 80;

/** The keys of a command line. A script or code is compared with all that is said beside it. */
const LINE_KEYS = ['command', 'cmd'];

/** Where a task works: a rule made in one is not used in the other. */
export type TaskFolderKind = 'own copy' | "floor's folder";

/** What the desk holds of a request, with what its call's earlier reports filled in. */
type Held = Pick<
  PermissionRequest,
  | 'title'
  | 'detail'
  | 'detailCut'
  | 'partlyUnread'
  | 'toolKind'
  | 'actionKind'
  | 'paths'
  | 'question'
  | 'access'
  | 'options'
> &
  Reported &
  Pick<NamedFiles, 'locations'>;

/** A command a harness starts in a terminal. */
type Start = {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly taskFolder: string;
};

/** What a request is compared by; `kept` names it, so two ways of comparing never give one digest. */
type Compared = {
  readonly kept: 'request' | 'command';
  readonly request: Held;
  readonly input: ReviewInput;
};

/**
 * When two requests are the very same one, to the letter; a command's description and how long to wait for it aside. "Always" keeps a keyed digest of the kind, the title and the
 * full uncut text, so nothing of a request is stored to compare it and a digest cannot be guessed from outside the
 * office. A Needs-you row holds only requests with one digest.
 */
@Injectable()
export class ExactRequests {
  constructor(
    private readonly ruleReviewing: RuleReviewing,
    private readonly secrets: PayloadSecrets,
    private readonly key: ProposalKey,
    private readonly requestKinds: RequestKinds,
  ) {}

  /**
   * What "Always" keeps of a request; nothing where it is not offered: a question, a plan, a request part of which was
   * not read, no single one-time allow to give, no full text that says what runs, or a card that does not show it whole.
   */
  ofRequest(
    request: Held,
    input: ReviewInput | undefined,
    folder: TaskFolderKind,
  ): string | undefined {
    const [once, ...others] = request.options.filter((option) => option.kind === 'allow_once');
    const plan = this.requestKinds.of(request) === 'switch_mode';
    if (request.question || request.partlyUnread || plan || !once || others.length > 0) {
      return undefined;
    }
    if (!input || input.onceOnly || input.tooLong || !this.says(request, input)) {
      return undefined;
    }
    if (!this.showsWhole(request, input)) return undefined;
    const compared = this.compared(request, input);
    const words = this.matchedWords(compared.request, compared.input);
    return this.digest([compared.kept, folder, once.name, ...words]);
  }

  /**
   * As `ofRequest`, for a terminal's command: only in the task's own folder with no variables, so the rule holds in
   * whichever folder the next task has.
   */
  ofStart(
    { command, args, env, cwd, taskFolder }: Start,
    folder: TaskFolderKind,
  ): string | undefined {
    if (Object.keys(env).length > 0 || cwd !== taskFolder) return undefined;
    return this.digest(['start', folder, command, args]);
  }

  /**
   * The row a card shares with others: a digest of all the office holds of it. A request the office does not hold whole,
   * whose text does not say what runs, or whose effect depends on what stood there when asked, has a row of its own.
   */
  sameAs(cardId: string, request: Held, input: ReviewInput | undefined): string {
    if (request.partlyUnread || input?.unread || input?.tooLong || input?.onceOnly) return cardId;
    if (!request.question && !(input && this.says(request, input))) return cardId;
    const options = request.options.map(({ kind, name }) => [kind, name]);
    const { toolKind, actionKind, title, detail, paths, question, access } = request;
    const words = [toolKind, actionKind, title, detail, paths, input, question, access, options];
    return this.digest(['row', ...words, ...this.filledIn(request)]) ?? cardId;
  }

  /** As `sameAs`, for a terminal's card: the folder and each variable's value count too. */
  startSameAs(cardId: string, { command, args, env, cwd }: Start): string {
    return this.digest(['terminal row', command, args, cwd, env]) ?? cardId;
  }

  /**
   * A rule's title and text as it is stored and shown: the title alone, cut, with tokens and keys taken out. Nothing
   * reads the text of a rule for one exact request, so none of the request's is kept in it.
   */
  shown(title: string): { readonly title: string; readonly text: string } {
    // Never half of a character written as two code units.
    const cut = this.secrets
      .hide(title, [])
      .text.slice(0, SHOWN_TITLE)
      .replace(/[\uD800-\uDBFF]$/, '');
    return { title: cut, text: cut };
  }

  private says(request: Held, input: ReviewInput): boolean {
    return this.ruleReviewing.saysWhatRuns(input, this.requestKinds.of(request));
  }

  /**
   * The words the request was asked with and the kind only its reports gave, where either differs from what was filled
   * in. A request that was filled in is then never the very one that said as much itself.
   */
  private filledIn({ asAsked, reportedKind }: Held): readonly unknown[] {
    return asAsked || reportedKind ? [{ asAsked, reportedKind }] : [];
  }

  /**
   * The request without what an agent writes anew each time it asks for one command: a text that describes it and a
   * number that says how long to wait, with their copies in the title and the text. Any other request is compared as it is.
   */
  private compared(request: Held, input: ReviewInput): Compared {
    const given = input.input;
    const runs =
      this.requestKinds.of(request) === 'execute' &&
      this.isRecord(given) &&
      Object.keys(given).some((name) => LINE_KEYS.includes(name));
    if (!runs) return { kept: 'request', request, input };
    const entries: [string, unknown][] = Object.entries(given);
    const said = new Set(
      entries.flatMap(([name, value]) =>
        DESCRIPTION_KEYS.includes(name) && typeof value === 'string' ? [value] : [],
      ),
    );
    const about = ([name, value]: [string, unknown]) =>
      (DESCRIPTION_KEYS.includes(name) && typeof value === 'string') ||
      (TIMEOUT_KEYS.includes(name) && typeof value === 'number');
    const own = (text: string | undefined) =>
      text === undefined || said.has(text) ? undefined : text;
    // Read while the input is whole: a text that writes it out holds the description too.
    const derived = (detail: string | undefined) =>
      detail !== undefined && this.repeats(request, detail, input);
    const { title, detail, asAsked, ...rest } = request;
    const { title: copy, content, input: _, ...full } = input;
    const shownContent = content?.filter((item) => !this.isTextOf(item, said));
    return {
      kept: 'command',
      request: {
        ...rest,
        title: own(title) ?? '',
        ...(derived(detail) || own(detail) === undefined ? {} : { detail }),
        ...(asAsked
          ? {
              asAsked: {
                title: own(asAsked.title) ?? '',
                ...(derived(asAsked.detail) || own(asAsked.detail) === undefined
                  ? {}
                  : { detail: asAsked.detail }),
              },
            }
          : {}),
      },
      input: {
        ...full,
        title: own(copy) ?? '',
        input: Object.fromEntries(entries.filter((entry) => !about(entry))),
        ...(shownContent?.length ? { content: shownContent } : {}),
      },
    };
  }

  /** Whether an item the request would show is one of these texts and nothing else. */
  private isTextOf(item: unknown, texts: ReadonlySet<string>): boolean {
    if (!this.isRecord(item) || !('type' in item) || item.type !== 'content') return false;
    const text = this.textOf([item]);
    return text !== undefined && texts.has(text);
  }

  /**
   * What makes a request the very same one. The card's text is left out where it only repeats what the tool is given or
   * would show, so that laying a card out another way does not end a saved rule.
   */
  private matchedWords(request: Held, input: ReviewInput): readonly unknown[] {
    // Of the files, the locations alone: the input holds every other one, and saved rules were made this way.
    const { toolKind, actionKind, title, detail, locations } = request;
    const derived = detail !== undefined && this.repeats(request, detail, input);
    const shown = derived ? undefined : detail;
    return [toolKind, actionKind, title, shown, locations, input, ...this.filledIn(request)];
  }

  private repeats(request: Held, detail: string, { input, content }: ReviewInput): boolean {
    return (
      this.isWrittenOut(detail, request, input) ||
      detail === this.textOf(content) ||
      this.valuesOf(input).includes(detail) ||
      this.commandLine(input) === this.unquoted(detail)
    );
  }

  /**
   * Whether the card shows what would happen whole: the input written out, or each part of it as the card's title or
   * text, or the command line as one of them with nothing else but words about it and how long to wait. A change to a file
   * must be in what is shown. A text that ends as a cut one does is never whole.
   */
  private showsWhole(request: Held, { input, content }: ReviewInput): boolean {
    // The ellipsis is a second guard, for a text cut with nothing to say so.
    const cut = request.detailCut !== undefined || request.detail?.endsWith('…');
    if (input === undefined || cut) return false;
    if (!this.showsChanges(input, content ?? [])) return false;
    if (this.isWrittenOut(request.detail, request, input)) return true;
    const texts = [request.title, request.detail].map((text) => this.unquoted(text ?? ''));
    if (typeof input === 'string') return texts.includes(input);
    if (!this.isRecord(input)) return false;
    const line = this.commandLine(input);
    // Only the key the line was read from: a second command under the other one is not shown by it.
    const inLine =
      line !== undefined && texts.includes(line) ? [this.commandKey(input), 'args'] : [];
    return Object.entries(input).every(
      ([name, value]) =>
        inLine.includes(name) ||
        (typeof value === 'string' && texts.includes(value)) ||
        (inLine.length > 0 && typeof value === 'string' && DESCRIPTION_KEYS.includes(name)) ||
        (typeof value === 'number' && TIMEOUT_KEYS.includes(name)),
    );
  }

  /**
   * Whether a text is the input written out as JSON, however it is laid out. A connection's card, which the office
   * writes itself, shows the arguments, and names the connection and operation in its title.
   */
  private isWrittenOut(text: string | undefined, request: Held, input: unknown): boolean {
    if (text === undefined || input === undefined) return false;
    const shown =
      request.actionKind === 'outside' && this.isRecord(input) && 'arguments' in input
        ? input.arguments
        : input;
    if (typeof shown !== 'object') return false;
    try {
      return this.written(JSON.parse(text)) === this.written(shown);
    } catch {
      return false;
    }
  }

  /** Whether every change to a file the request would show is among the values of its input. */
  private showsChanges(input: unknown, content: readonly unknown[]): boolean {
    const given = new Set(this.valuesOf(input));
    return content.every(
      (item) =>
        !this.isRecord(item) ||
        !('type' in item) ||
        item.type !== 'diff' ||
        Object.entries(item)
          .filter(([name]) => name === 'path' || name === 'oldText' || name === 'newText')
          .every(([, value]) => value === null || given.has(value)),
    );
  }

  /** Every value inside, walked without recursion. */
  private valuesOf(value: unknown): readonly unknown[] {
    const found: unknown[] = [];
    const left = [value];
    while (left.length > 0) {
      const next = left.pop();
      if (typeof next !== 'object' || next === null) found.push(next);
      else for (const part of Object.values(next)) left.push(part);
    }
    return found;
  }

  private commandKey(input: object): 'command' | 'cmd' {
    return 'command' in input ? 'command' : 'cmd';
  }

  /** The command and its arguments as one line; none where joining them would hide where one ends. */
  private commandLine(input: unknown): string | undefined {
    if (!this.isRecord(input)) return undefined;
    const key = this.commandKey(input);
    const command = Object.entries(input).find(([name]) => name === key)?.[1];
    const args = 'args' in input ? input.args : [];
    const words = [command, args].flat();
    if (!words.every((word) => typeof word === 'string')) return undefined;
    if (words.length > 1 && words.some((word) => /\s/.test(word))) return undefined;
    return words.join(' ');
  }

  /** The text blocks of what the request would show, as a card joins them. */
  private textOf(content: readonly unknown[] = []): string | undefined {
    const texts = content.flatMap((item) => {
      const block = this.isRecord(item) && 'content' in item ? item.content : undefined;
      return this.isRecord(block) && 'text' in block && typeof block.text === 'string'
        ? [block.text]
        : [];
    });
    return texts.length > 0 ? texts.join('\n') : undefined;
  }

  /** A card may show its command line between backticks. */
  private unquoted(text: string): string {
    return text.length > 1 && text.startsWith('`') && text.endsWith('`') ? text.slice(1, -1) : text;
  }

  private isRecord(value: unknown): value is object {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  /** Written out the same whatever the order of an object's fields. */
  private written(value: unknown): string {
    return JSON.stringify(value, (_, part: unknown) =>
      this.isRecord(part)
        ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
        : part,
    );
  }

  /** Nothing where it cannot be written out, such as an input nested too deep, or the office's key cannot be had. */
  private digest(words: readonly unknown[]): string | undefined {
    const [key, failure] = this.key.key();
    if (failure) return undefined;
    try {
      return createHmac('sha256', key).update(this.written(words)).digest('hex');
    } catch {
      return undefined;
    }
  }
}
