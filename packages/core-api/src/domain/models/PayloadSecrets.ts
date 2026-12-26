import { Injectable } from '@nestjs/common';

const HIDDEN = '[hidden]';
/** An office secret shorter than this would hide ordinary words; real ones are far longer. */
const MIN_SECRET = 8;

/** The quotes and backslashes a value may open with, when it is written inside JSON. */
const QUOTES = /^[\\"']+/;

const SHAPES: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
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

/**
 * A key named like a password, secret, token, key, authorization, cookie, credential or auth (not author), and the value after it (`key: v`, `"key": "v"`, `key=v`), also as it
 * reads inside a JSON string that holds JSON (`\"key\":\"v\"`) and with an escaped quote in the value.
 */
const NAMED =
  /(\b[\w-]*(?:password|passwd|pwd|secret|token|key|authorization|cookie|credential|auth(?!or))[\w-]*\\*"?\s*[:=]\s*)("(?:\\.|[^"\\])*"|\\+"[^"]*"|'[^']*'|[^\s,;&}]+)/gi;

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
    result = result.replace(NAMED, (match, name: string, value: string) =>
      value.replace(QUOTES, '').startsWith(HIDDEN) ? match : `${name}${count()}`,
    );
    return { text: result, hidden };
  }
}
