// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlainTexts } from '@cubo/contract/kernel/PlainTexts';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PayloadSecrets } from './PayloadSecrets';

/** How much of the end of a failed install's output the card keeps, in characters. */
export const MAX_INSTALL_DETAIL = 500;

/** The account the office runs as, whose home folder and name no card shows. */
export type Account = { readonly home: string; readonly user: string };

const ESCAPE = String.fromCharCode(0x1b);
const BELL = String.fromCharCode(0x07);

/** Escape sequences of a terminal: colours, cursor moves and window titles. */
const ANSI = new RegExp(
  `${ESCAPE}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${BELL}${ESCAPE}]*(?:${BELL}|${ESCAPE}\\\\)?|[@-Z\\\\-_])`,
  'g',
);

/**
 * A URL's user and password, up to the last `@`. After a `:`, the password may hold a `/` or an `@` of its own, and digits
 * before a `/` may be a password or a port: with an `@` later in the same word they are hidden, which may hide part of a
 * harmless address.
 */
const URL_LOGIN = /(\b[a-z][a-z0-9+.-]*:\/\/)(?:[^\s/@:]*:\S*@|[^\s/]*@)/gi;

const REGEXP_SPECIALS = /[.*+?^${}()|[\]\\]/g;

/** What an installer printed, made safe to show on a card: it is hostile text, from a program and from a download. */
@Injectable()
export class InstallerOutput {
  constructor(
    private readonly texts: PlainTexts,
    private readonly secrets: PayloadSecrets,
  ) {}

  /** The end of the output, after control characters, secrets, the home folder and the user name are out of all of it. */
  clean(output: string, account: Account, officeSecrets: readonly string[]): string {
    const plain = this.texts.clean(output.replace(/\r\n?/g, '\n').replace(ANSI, ''));
    const hidden = this.secrets.hide(plain, officeSecrets).text.replace(URL_LOGIN, '$1[hidden]@');
    const unnamed = this.withoutUser(this.withoutHome(hidden, account.home), account.user);
    return Array.from(unnamed).slice(-MAX_INSTALL_DETAIL).join('').trimStart();
  }

  private withoutHome(text: string, home: string): string {
    // A home of `/` or nothing would rewrite every path.
    return home.length > 1 ? text.split(home).join('~') : text;
  }

  /** The name as a word of its own, in any case: never a few letters inside another word. */
  private withoutUser(text: string, user: string): string {
    if (user === '') return text;
    const name = user.replace(REGEXP_SPECIALS, '\\$&');
    return text.replace(new RegExp(`(?<![A-Za-z0-9])${name}(?![A-Za-z0-9])`, 'gi'), '[user]');
  }
}
