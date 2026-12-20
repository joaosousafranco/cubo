import { Injectable } from '@nestjs/common';

/** A name that says it holds a secret: a query parameter, a command-line flag or a variable. */
const SECRET_NAME = /token|key|secret|passw|auth/i;

/** Tells whether an address or a command line carries a secret, so that none is written where an agent reads it. */
@Injectable()
export class SecretSigns {
  /** A URL with a user or password, or a query parameter named like a token, key, secret, password or auth. */
  urlCarriesSecret(address: string): boolean {
    if (!URL.canParse(address)) return false;
    const url = new URL(address);
    return (
      url.username !== '' ||
      url.password !== '' ||
      [...url.searchParams.keys()].some((name) => SECRET_NAME.test(name))
    );
  }

  /** A command line's words with a flag or variable so named and given a value, or a URL that carries a secret. */
  wordsCarrySecret(words: readonly string[]): boolean {
    return words.some((word, index) => {
      const assigned = /^-{0,2}([A-Za-z_][\w-]*)=/.exec(word);
      if (assigned) return SECRET_NAME.test(assigned[1]!);
      const flag = /^--?([\w-]+)$/.exec(word);
      const next = words[index + 1];
      if (flag && next !== undefined && !next.startsWith('-')) return SECRET_NAME.test(flag[1]!);
      return /^https?:\/\//i.test(word) && this.urlCarriesSecret(word);
    });
  }
}
