import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PayloadSecrets } from './PayloadSecrets';
import type { ReviewInput } from './ReviewInput';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RuleReviewing } from './RuleReviewing';
import type { PermissionRequest } from './Task';

/** A rule's title and text, at their longest. */
const SHOWN_TITLE = 80;
const SHOWN_TEXT = 400;

/** What the desk holds of a request. */
type Held = Pick<
  PermissionRequest,
  'title' | 'detail' | 'toolKind' | 'actionKind' | 'paths' | 'question' | 'access' | 'options'
>;

/** A command a harness starts in a terminal. */
type Start = {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly taskFolder: string;
};

/**
 * When two requests are the very same one, to the letter. "Always" keeps a digest of the kind, the title and the full
 * uncut text, so nothing of a request is stored to compare it, and a Needs-you row holds only requests with one digest.
 */
@Injectable()
export class ExactRequests {
  constructor(
    private readonly ruleReviewing: RuleReviewing,
    private readonly secrets: PayloadSecrets,
  ) {}

  /**
   * What "Always" keeps of a request; nothing where it is not offered: a question, a plan, no single one-time allow to
   * give, or no full text that says what runs.
   */
  ofRequest(request: Held, input: ReviewInput | undefined): string | undefined {
    const once = request.options.filter((option) => option.kind === 'allow_once');
    if (request.question || request.toolKind === 'switch_mode' || once.length !== 1) {
      return undefined;
    }
    if (!input || input.onceOnly || input.tooLong || !this.ruleReviewing.saysWhatRuns(input)) {
      return undefined;
    }
    return this.digest(['request', ...this.wordsOf(request, input)]);
  }

  /**
   * As `ofRequest`, for a terminal's command: only in the task's own folder with no variables, so the rule holds in
   * whichever folder the next task has.
   */
  ofStart({ command, args, env, cwd, taskFolder }: Start): string | undefined {
    if (Object.keys(env).length > 0 || cwd !== taskFolder) return undefined;
    return this.digest(['start', command, args]);
  }

  /**
   * The row a card shares with others: a digest of all the office holds of it. A request the office does not hold whole,
   * or whose effect depends on what stood there when asked, has a row of its own.
   */
  sameAs(cardId: string, request: Held, input: ReviewInput | undefined): string {
    if (input?.unread || input?.tooLong || input?.onceOnly) return cardId;
    const options = request.options.map(({ kind, name }) => [kind, name]);
    const words = [...this.wordsOf(request, input), request.question, request.access, options];
    return this.digest(['row', ...words]) ?? cardId;
  }

  /** As `sameAs`, for a terminal's card: the folder and each variable's value count too. */
  startSameAs({ command, args, env, cwd }: Start): string {
    return this.digest(['terminal row', command, args, cwd, env])!;
  }

  /** A rule's title and text as it is stored and shown: cut, with tokens and keys taken out. */
  shown(
    title: string,
    { title: asked, detail }: Pick<PermissionRequest, 'title' | 'detail'>,
  ): { readonly title: string; readonly text: string } {
    const text = [asked, detail].filter(Boolean).join('\n');
    return { title: this.cut(title, SHOWN_TITLE), text: this.cut(text, SHOWN_TEXT) };
  }

  private cut(text: string, max: number): string {
    // Never half of a character written as two code units.
    return this.secrets
      .hide(text, [])
      .text.slice(0, max)
      .replace(/[\uD800-\uDBFF]$/, '');
  }

  private wordsOf(
    { toolKind, actionKind, title, detail, paths }: Held,
    input: ReviewInput | undefined,
  ): readonly unknown[] {
    return [toolKind, actionKind, title, detail, paths, input];
  }

  /** Nothing where it cannot be written out, such as an input nested too deep. */
  private digest(words: readonly unknown[]): string | undefined {
    try {
      // The same input in another order of its fields is the same input.
      const text = JSON.stringify(words, (_, value: unknown) =>
        typeof value === 'object' && value !== null && !Array.isArray(value)
          ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
          : value,
      );
      return createHash('sha256').update(text).digest('hex');
    } catch {
      return undefined;
    }
  }
}
