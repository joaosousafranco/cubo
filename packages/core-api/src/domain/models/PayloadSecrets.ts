import { Injectable } from '@nestjs/common';

import { MixedRunShape } from './MixedRunShape';
import { WebTokenScan } from './WebTokenScan';

const HIDDEN = '[hidden]';
/** An office secret shorter than this would hide ordinary words; real ones are far longer. */
const MIN_SECRET = 8;

/** Where JSON web tokens come among the shapes: they are found by a scan of their own. */
const WEB_TOKENS = 'web-tokens';
type Shape = RegExp | MixedRunShape | typeof WEB_TOKENS;

/** Tokens known by how they start, as long as the real ones. */
const PREFIXED_TOKENS: readonly Shape[] = [
  /\bnpm_[A-Za-z0-9]{36,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g,
  /\bAIza[0-9A-Za-z_-]{35,}/g,
  /\b[rs]k_(?:live|test)_[A-Za-z0-9]{16,}/g,
];

const SHAPES: readonly Shape[] = [
  /\bBearer(?:\s|\\[tnr])+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\bAuthorization\s*:\s*Basic(?:\s|\\[tnr])+[A-Za-z0-9+/=._~-]{4,}/gi,
  /\b(?:Set-)?Cookie\s*:\s*[^\s"\\][^\r\n"\\]*/gi,
  WEB_TOKENS,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bev[sk]_[A-Za-z0-9_-]+/g,
  ...PREFIXED_TOKENS,
];

/** Between two lines of a key: white space, or a line end as it is written inside a text. */
const LINE_END = String.raw`(?:\s|\\{1,8}[rn])+`;
const KEY_CHARS = '[A-Za-z0-9+/=]';
const KEY_LINES = `(?:${LINE_END}${KEY_CHARS}{40,})+(?:${LINE_END}${KEY_CHARS}{1,39})?`;
const KEY_MARKER = '[A-Z ]{0,40}PRIVATE KEY-----';

/**
 * Shapes that end where the secret does, for text that must keep all the rest: none reads on to the end of a line. Each
 * is as long and as mixed as the real thing, so the name of a folder or a target is not taken for one. A private key
 * counts by its lines, with either end of its block beside them: one cut short is still a key.
 */
const FIXED_SHAPES: readonly Shape[] = [
  new RegExp(`-----BEGIN ${KEY_MARKER}${KEY_LINES}(?:${LINE_END}-----END ${KEY_MARKER})?`, 'g'),
  // The start was cut: looked for only where a run of key characters starts, so a long one is read once.
  new RegExp(
    String.raw`(?:(?<!${KEY_CHARS})|(?<=\\[rn]))(?:${KEY_CHARS}{40,}${LINE_END})+(?:${KEY_CHARS}{1,39}${LINE_END})?-----END ${KEY_MARKER}`,
    'g',
  ),
  /\bBearer\s+(?=[A-Za-z._+=-]*\d)[A-Za-z0-9][A-Za-z0-9._+=-]{19,}/gi,
  /\bAuthorization\s*:\s*Basic\s+[A-Za-z0-9+/=]{8,}/gi,
  WEB_TOKENS,
  new MixedRunShape(/\bsk-([A-Za-z0-9_-]{32,})/g, [/\d/, /[A-Z]/]),
  // Keys written in hex after their prefixes: no name of a thing holds so long a run of it.
  /\bsk-(?:[a-z0-9]{1,16}-){0,4}[a-f0-9]{32,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{36,}/g,
  new MixedRunShape(/\bgithub_pat_([A-Za-z0-9_]{36,})/g, [/\d/, /[A-Z]/]),
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  new MixedRunShape(/\bxox[abprs]-([A-Za-z0-9-]{20,})/g, [/\d/]),
  ...PREFIXED_TOKENS,
  /\bhf_[A-Za-z0-9]{34,}/g,
  /\bSG\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{40,}/g,
  /\bxapp-\d-[A-Z0-9]{8,}-\d{8,}-[A-Za-z0-9]{32,}/g,
  /\bdckr_pat_[A-Za-z0-9_-]{27,}/g,
  /\bpypi-[A-Za-z0-9_-]{50,}/g,
  // A chat webhook's address is its own secret: only its path is hidden, so where it posts is still read.
  /(?<=\bhooks\.slack\.com\/(?:services|workflows|triggers)\/)[A-Za-z0-9_/-]{20,}/g,
  // The office's own event secrets and signing keys: 32 random bytes.
  /\bev[sk]_[A-Za-z0-9_-]{43,}/g,
];

const PEM_BEGIN = '-----BEGIN ';
const PEM_END = '-----END ';
const PEM_LABEL_END = 'PRIVATE KEY-----';
const PEM_DASHES = 5;
const SPACE = 0x20;
const CAPITAL_A = 0x41;
const CAPITAL_Z = 0x5a;

/**
 * A key's name is read this far back from its `:` or `=`, so a long run of word characters costs no more than a short one.
 * Only the last 128 characters of a name are looked at: real names (`db_password`, `X-Api-Key`) are far shorter, and a
 * name longer than that is the sender's own text, not a field an office tool wrote.
 */
const MAX_KEY = 128;
/** A key's name, the backslashes and quote before its `:` or `=`, and what follows it up to its value (also as it reads inside a JSON string, `\"key\":\"`). */
const KEYED = new RegExp(String.raw`([\w-]{1,${MAX_KEY}})(\\*)("?)(\s*[:=]\s*)`, 'g');
/** A key named like a password, secret, token, key, authorization, cookie, credential, auth (not author), session, JWT, bearer or signature. */
const SECRET_KEY =
  /password|passwd|pwd|secret|token|key|authorization|cookie|credential|auth(?!or)|session|jwt|bearer|signature/i;
/** `pass` and `sid` are secret names only as a word of the key (`user_pass`, `userPass`, `connect.sid`), not inside `passed` or `inside`. */
const SECRET_WORDS: ReadonlySet<string> = new Set(['pass', 'sid']);
const KEY_WORDS = /[A-Za-z][a-z0-9]*|[A-Z0-9]+(?![a-z])/g;
/** What may follow a balanced value after a key with no quotes: the end of the text, a space or a separator. Anything else is part of the value. */
const VALUE_BREAK = /[\s,;}\]"\\]/;
/** A value that is only the hidden mark, with the quotes and backslashes it is wrapped in when it is written inside JSON. */
const ALREADY_HIDDEN = /^[\\"']*\[hidden\][\\"']*$/;
/** What ends a bare value after a quoted key: a JSON number, `true` or `null`. */
const BARE_JSON_END = /[\s,}\]"\\]/;

/** How much of a text the scans for balanced values may read in total, as a multiple of its length. */
const SCAN_BUDGET = 2;

/** What was hidden from a text, and how many values. */
export type Hidden = { readonly text: string; readonly hidden: number };

/** Hides what looks like a secret in text that came from outside, and always hides the office's own secrets. */
@Injectable()
export class PayloadSecrets {
  hide(text: string, officeSecrets: readonly string[]): Hidden {
    let hidden = 0;
    let result = text;
    const count = (): string => {
      hidden += 1;
      return HIDDEN;
    };
    for (const secret of this.worthHiding(officeSecrets)) {
      const parts = result.split(secret);
      hidden += parts.length - 1;
      result = parts.join(HIDDEN);
    }
    result = this.hidePrivateKeys(result, count);
    result = this.hideShapes(result, SHAPES, count);
    result = this.hideNamed(result, count);
    return { text: result, hidden };
  }

  /**
   * Hides only the office's own secrets and tokens of a fixed shape. Unlike `hide` it never takes the rest of a line, so
   * what a command does stays readable.
   */
  hideKnown(text: string, officeSecrets: readonly string[]): string {
    let result = text;
    for (const secret of this.worthHiding(officeSecrets))
      result = result.split(secret).join(HIDDEN);
    return this.hideShapes(result, FIXED_SHAPES, () => HIDDEN);
  }

  /** Whether a name is like a password's, a token's or a key's. */
  namesASecret(name: string): boolean {
    return (
      SECRET_KEY.test(name) ||
      [...name.matchAll(KEY_WORDS)].some(([word]) => SECRET_WORDS.has(word.toLowerCase()))
    );
  }

  private hideShapes(text: string, shapes: readonly Shape[], mark: () => string): string {
    return shapes.reduce<string>((result, shape) => {
      if (shape === WEB_TOKENS) return new WebTokenScan(result).replaced(mark);
      if (shape instanceof MixedRunShape) return shape.replaced(result, mark);
      return result.replace(shape, mark);
    }, text);
  }

  private worthHiding(officeSecrets: readonly string[]): readonly string[] {
    return officeSecrets.filter((candidate) => candidate.length >= MIN_SECRET);
  }

  /**
   * Each private key block, from its BEGIN to its END; a BEGIN with no END hides to the end of the text. An END with no
   * BEGIN of its own (a key whose start was cut) hides back to the block before it, or to the start. One pass.
   */
  private hidePrivateKeys(text: string, count: () => string): string {
    let result = '';
    let cursor = 0;
    let begin = this.findMarker(text, PEM_BEGIN, 0);
    for (;;) {
      const end = this.findMarker(text, PEM_END, cursor);
      if (end !== undefined && (begin === undefined || end.start < begin.start)) {
        result += count();
        cursor = end.end;
        continue;
      }
      if (begin === undefined) return result + text.slice(cursor);
      const closing = this.findMarker(text, PEM_END, begin.end);
      result += text.slice(cursor, begin.start) + count();
      if (closing === undefined) return result;
      cursor = closing.end;
      begin = this.findMarker(text, PEM_BEGIN, cursor);
    }
  }

  /** The first `opener`, label, `PRIVATE KEY-----` at or after `from`, found with `indexOf` so each character is read once. */
  private findMarker(
    text: string,
    opener: string,
    from: number,
  ): { readonly start: number; readonly end: number } | undefined {
    let closer = -1;
    let start = text.indexOf(opener, from);
    while (start !== -1) {
      const label = start + opener.length;
      if (closer < label) closer = text.indexOf(PEM_LABEL_END, label);
      if (closer === -1) return undefined;
      if (this.labelEnd(text, label) >= closer + PEM_LABEL_END.length - PEM_DASHES) {
        return { start, end: closer + PEM_LABEL_END.length };
      }
      start = text.indexOf(opener, label);
    }
    return undefined;
  }

  /** Where the run of capital letters and spaces that starts at `from` ends: a label such as `RSA `, `EC ` or `ENCRYPTED `. */
  private labelEnd(text: string, from: number): number {
    let end = from;
    while (end < text.length) {
      const code = text.charCodeAt(end);
      if (code !== SPACE && (code < CAPITAL_A || code > CAPITAL_Z)) break;
      end += 1;
    }
    return end;
  }

  /** The value after each key named like a secret, unless it is already hidden. One pass over the text. */
  private hideNamed(text: string, count: () => string): string {
    const jsonLike = this.isJson(text);
    const budget = { left: SCAN_BUDGET * text.length };
    let result = '';
    let cursor = 0;
    for (const key of text.matchAll(KEYED)) {
      if (key.index < cursor || !this.namesASecret(String(key[1]))) continue;
      const start = key.index + key[0].length;
      const value = this.valueAt(
        text,
        start,
        String(key[2]).length,
        key[3] === '"',
        jsonLike,
        budget,
      );
      if (value === undefined) continue;
      const shown = text.slice(start, value.end);
      result += text.slice(cursor, start);
      result += ALREADY_HIDDEN.test(shown) ? shown : this.mark(count(), value.quote);
      cursor = value.end;
    }
    return result + text.slice(cursor);
  }

  /** Whether the whole text is JSON, where a quote ends a bare value; in any other text a bare value runs to the end of the line. */
  private isJson(text: string): boolean {
    try {
      JSON.parse(text);
      return true;
    } catch {
      return false;
    }
  }

  /** The hidden mark, in the quotes of the JSON value it stands for, so that JSON stays JSON. */
  private mark(hidden: string, quote: string): string {
    return `${quote}${hidden}${quote}`;
  }

  /**
   * Where the value that starts at `start` ends, and the quotes its mark is wrapped in. A string, object or array is
   * read whole, balanced; any other value after a quoted key stops at its separator; outside JSON a value is the rest of the line.
   */
  private valueAt(
    text: string,
    start: number,
    keyLevel: number,
    quotedKey: boolean,
    jsonLike: boolean,
    budget: { left: number },
  ): { readonly end: number; readonly quote: string } | undefined {
    if (start >= text.length) return undefined;
    let level = keyLevel;
    let first = start;
    while (text[first] === '\\') first += 1;
    if (first > start && text[first] === '"') level = first - start;
    const opens = text[start] === '{' || text[start] === '[' || text[first] === '"';
    const quote = quotedKey ? `${'\\'.repeat(level)}"` : '';
    if (opens) {
      const end = this.balancedEnd(text, start, level, budget);
      if (end !== undefined && (quotedKey || this.endsValue(text, end))) return { end, quote };
    }
    const end = this.bareEnd(text, start, quotedKey, jsonLike);
    return end > start ? { end, quote } : undefined;
  }

  /** The end of the string, object or array that starts at `start`, quotes read as `level` backslashes and a `"`. */
  private balancedEnd(
    text: string,
    start: number,
    level: number,
    budget: { left: number },
  ): number | undefined {
    let depth = 0;
    let inString = false;
    let run = 0;
    for (let index = start; index < text.length; index += 1) {
      budget.left -= 1;
      if (budget.left < 0) return text.length;
      const char = text[index];
      if (char === '\\') {
        run += 1;
        continue;
      }
      const quoted = char === '"' && (level === 0 ? run % 2 === 0 : run === level);
      run = 0;
      if (quoted) {
        inString = !inString;
        if (!inString && depth === 0) return index + 1;
      } else if (!inString && (char === '{' || char === '[')) {
        depth += 1;
      } else if (!inString && (char === '}' || char === ']')) {
        depth -= 1;
        if (depth <= 0) return index + 1;
      }
    }
    return undefined;
  }

  private endsValue(text: string, end: number): boolean {
    return end >= text.length || VALUE_BREAK.test(String(text[end]));
  }

  /** The end of a value that is not a string, object or array: a single-quoted string, a JSON literal after a quoted key, or the rest of the line. */
  private bareEnd(text: string, start: number, quotedKey: boolean, jsonLike: boolean): number {
    if (text[start] === "'") {
      const close = this.lineEnd(text, start + 1, false, "'");
      if (text[close] === "'") return close + 1;
      return close;
    }
    if (!quotedKey || text[start] === '\\') return this.lineEnd(text, start, jsonLike);
    let end = start;
    while (end < text.length && !BARE_JSON_END.test(String(text[end]))) end += 1;
    return end;
  }

  /** The end of the line; inside JSON text, also where the string it sits in ends or an escaped line break starts. */
  private lineEnd(text: string, start: number, jsonLike: boolean, stop = ''): number {
    let end = start;
    while (end < text.length) {
      const char = text[end];
      if (char === '\n' || char === '\r' || char === stop) break;
      if (jsonLike && char === '"') break;
      if (jsonLike && char === '\\') {
        const next = text[end + 1];
        if (next === '\\') {
          end += 2;
          continue;
        }
        if (next === '"' || next === 'n' || next === 'r') break;
      }
      end += 1;
    }
    return end;
  }
}
