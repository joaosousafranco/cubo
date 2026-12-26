import { Injectable } from '@nestjs/common';

const HIDDEN = '[hidden]';
/** An office secret shorter than this would hide ordinary words; real ones are far longer. */
const MIN_SECRET = 8;

const SHAPES: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{0,20000}?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bBearer(?:\s|\\[tnr])+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\bAuthorization\s*:\s*Basic(?:\s|\\[tnr])+[A-Za-z0-9+/=._~-]{4,}/gi,
  /\b(?:Set-)?Cookie\s*:\s*[^\s"\\][^\r\n"\\]*/gi,
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bevs_[A-Za-z0-9_-]+/g,
];

/** A key's name is read this far back from its `:` or `=`, so a long run of word characters costs no more than a short one. */
const MAX_KEY = 128;
/** A key's name and what follows it up to its value, also as it reads inside a JSON string (`\"key\":\"`). */
const KEYED = new RegExp(String.raw`([\w-]{1,${MAX_KEY}})(\\*"?\s*[:=]\s*)`, 'g');
/** A key named like a password, secret, token, key, authorization, cookie, credential or auth (not author). */
const SECRET_KEY =
  /password|passwd|pwd|secret|token|key|authorization|cookie|credential|auth(?!or)/i;
/** The value after such a key: quoted, quoted inside a JSON string, in single quotes, or bare. */
const VALUE = /"(?:\\.|[^"\\])*"|\\+"[^"]*"|'[^']*'|[^\s,;&}]+/y;
/** A value that is only the hidden mark, with the quotes and backslashes it is wrapped in when it is written inside JSON. */
const ALREADY_HIDDEN = /^[\\"']*\[hidden\][\\"']*$/;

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
    for (const secret of officeSecrets.filter((candidate) => candidate.length >= MIN_SECRET)) {
      const parts = result.split(secret);
      hidden += parts.length - 1;
      result = parts.join(HIDDEN);
    }
    for (const shape of SHAPES) result = result.replace(shape, count);
    result = this.hideNamed(result, count);
    return { text: result, hidden };
  }

  /** The value after each key named like a secret, unless it is already hidden. One pass over the text. */
  private hideNamed(text: string, count: () => string): string {
    let result = '';
    let cursor = 0;
    for (const key of text.matchAll(KEYED)) {
      if (key.index < cursor || !SECRET_KEY.test(String(key[1]))) continue;
      const start = key.index + key[0].length;
      VALUE.lastIndex = start;
      const value = VALUE.exec(text)?.[0];
      if (value === undefined) continue;
      result += text.slice(cursor, start);
      result += ALREADY_HIDDEN.test(value) ? value : count();
      cursor = start + value.length;
    }
    return result + text.slice(cursor);
  }
}
