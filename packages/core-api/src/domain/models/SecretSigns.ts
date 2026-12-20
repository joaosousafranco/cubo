import { Injectable } from '@nestjs/common';

/** A name that says it holds a secret: a query parameter, a command-line flag or a variable. */
const SECRET_NAME = /token|key|secret|passw|auth/i;

/** A flag or variable given its value in the same word: `--name=value`, `name=value`, or Windows' `/name:value`. */
const ASSIGNED = /^(?:-{0,2}([A-Za-z_][\w-]*)=|\/([A-Za-z_][\w-]*)[=:])/;

/** A flag that takes the next word as its value: `-n`, `--name`, or Windows' `/name`. */
const FLAG = /^(?:--?|\/)([\w-]+)$/;

/** Tells whether an address or a command line carries a secret, so that none is written where an agent reads it. */
@Injectable()
export class SecretSigns {
  /**
   * A URL with a user or password, or a query parameter named like a token, key, secret, password or auth, also in its
   * fragment (`#access_token=…`), where sign-in flows put one.
   */
  urlCarriesSecret(address: string): boolean {
    if (!URL.canParse(address)) return false;
    const url = new URL(address);
    const names = [...url.searchParams.keys(), ...new URLSearchParams(url.hash.slice(1)).keys()];
    return (
      url.username !== '' || url.password !== '' || names.some((name) => SECRET_NAME.test(name))
    );
  }

  /**
   * A command line's words with a flag or variable so named and given a value, or a URL that carries a secret. A word
   * that holds spaces, such as a line of a harness's `## Args`, is read as the words it holds.
   */
  wordsCarrySecret(words: readonly string[]): boolean {
    const split = words.flatMap((word) => word.split(/\s+/).filter(Boolean));
    return split.some((word, index) => {
      if (/^https?:\/\//i.test(word)) return this.urlCarriesSecret(word);
      const assigned = ASSIGNED.exec(word);
      if (assigned) return SECRET_NAME.test(assigned[1] ?? assigned[2]!);
      const flag = FLAG.exec(word);
      const next = split[index + 1];
      return !!flag && next !== undefined && !next.startsWith('-') && SECRET_NAME.test(flag[1]!);
    });
  }
}
