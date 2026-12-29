// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PayloadSecrets } from './PayloadSecrets';
import { HARMLESS_VARIABLES, SHOWN_VARIABLES } from './RuleReviewPolicy';

const HIDDEN = '[hidden]';

/** A name after which a value is a secret: of an argument, a flag, a header, a parameter or a line of a screen. */
const SECRET =
  '(?:pass(?:word|wd|phrase|code)?(?![a-z])|pwd|secret|token(?!s(?![a-z])|izer)|api[_-]?key|(?:access|private|secret|client|ssh|signing|master|account|subscription|encryption|auth)[_-]?key|authorization|auth(?![a-z])|cookie|credentials?|session[_-]?(?:id|token|key)|jwt|bearer|signature|(?<![a-z])pat(?![a-z]))';
const SECRET_NAME = new RegExp(SECRET, 'i');
/** What an address may also call one. */
const ADDRESS_NAME = new RegExp(`${SECRET}|^(?:key|sig|sid|code|pass)$`, 'i');

/** Where a program's variables are given. */
const VARIABLES_KEY = /^(?:env|envs|env_?vars|env_?variables|environment|environment_?variables)$/i;

/**
 * A value as a shell writes it: quoted parts, substitutions and bare characters, run together. A quote never closed takes
 * the rest, so it is hidden with its value and read once.
 */
const WORD = String.raw`(?:"(?:\\[\s\S]|[^"\\])*"?|'[^']*'?|\x60[^\x60]{0,2000}\x60|\$\((?:[^()]|\([^()]{0,500}\)){0,2000}\)|[^\s;&|<>"'\x60)])+`;
/** `NAME=` where a word can start. */
const ASSIGNMENT = /(?<=^|[\s;&|({\x60"'])([A-Za-z_]\w*)=/g;
/** The value, read from where it starts. */
const VALUE = new RegExp(WORD, 'y');
/** What stands before an assignment to a program's variable: a command starts, or takes variables. */
const BEFORE_ASSIGNMENT =
  /(?:^|[\n;&|({`]|["']|(?:^|\s)(?:env|export|set|declare|-e|--env|--build-arg))[ \t]*$/;
/** A name a shell's variables are usually given. */
const CAPITALS = /^[A-Z_][A-Z0-9_]+$/;
/** Nothing, or another variable's name: no value of its own. */
const REFERENCE = /^(?:""|''|"?\$\{?\w+\}?"?)$/;

/** A flag named like a secret's and, after `=` or blanks, its value, in any text. */
const FLAG = new RegExp(
  String.raw`((?:^|[\s"'\x60])--?[\w-]{0,64}?${SECRET}[\w-]{0,64}(?:=|[ \t]+))(?!-)("[^"]*"|'[^']*'|[^\s"'\x60;&|]+)`,
  'gi',
);
/** An argument that is nothing but such a flag, so that the next one in the list is its value. */
const SECRET_FLAG = new RegExp(`^--?[\\w-]{0,64}?${SECRET}[\\w-]{0,64}$`, 'i');
/** `-u name:password` in a text: what comes before the password, and the password. */
const USER_FLAG = /((?:^|\s)(?:-u|--user)(?:=|[ \t]+)["']?[^\s"':]+:)([^\s"']+)/g;
/** The same value as an argument of its own, after `-u` or `--user`. */
const USER_AND_PASSWORD = /^([^\s:]+:)(\S+)$/;
/** A user and group by number, which `-u` also takes: no password. */
const NUMBERS = /^\d+:\d+$/;
/** A value that only says itself: nothing in it runs, or gives another variable a value. */
const PLAIN = /^(["']?)[\w.,:@/+-]*\1$/;
/** A short word or number: all that is shown of a variable that may be. */
const SHOWN_VALUE = /^(["']?)[\w.-]{0,40}\1$/;
const TYPE = String.raw`(?:string|number|boolean|bigint|symbol|unknown|any|never|object|null|undefined)(?:\[\])?`;
/** A member of the object the code is in: `this.token`. */
const OWN_MEMBER = String.raw`this(?:\??\.[A-Za-z_]\w{0,64}){1,8}`;
/** Nothing after it on its line that could be part of a value. */
const ENDS = String.raw`(?=[ \t]{0,16}(?:[;,)}\]\r\n]|$))`;
/** Code that only names a secret: a type, or a member of its own object, with nothing after it that could be a value. */
const NAMES_ONLY = String.raw`[ \t]{0,16}(?:${TYPE}(?:[ \t]{0,4}\|[ \t]{0,4}${TYPE}){0,8}|${OWN_MEMBER})${ENDS}`;
const MEMBER_ALONE = new RegExp(`^${OWN_MEMBER}[,)}\\]]{0,4}$`);
const PLAIN_NAME = String.raw`[A-Za-z_$][\w$]{0,64}`;
/** A call given nothing, or only names: no text or number. */
const CALL = String.raw`(?:await[ \t]{1,8})?(?:new[ \t]{1,8})?${PLAIN_NAME}(?:\??\.${PLAIN_NAME}){0,8}\((?:[ \t]{0,8}${PLAIN_NAME}(?:[ \t]{0,8},[ \t]{0,8}${PLAIN_NAME}){0,8})?[ \t]{0,8}\)`;
/** Code that says where a value comes from, or that there is none, read from where the value starts. */
const NO_VALUE_IN_CODE = new RegExp(
  String.raw`(?:${CALL}|(?:process|import\.meta)\.env\.${PLAIN_NAME}|null|None|undefined)${ENDS}`,
  'y',
);
/** All that may follow such code in what would be hidden: what closes around it. */
const CLOSING = /^[,)}\]]{0,4}$/;
/** An `=` with blanks on both sides, as code writes one and a shell does not. */
const SPACED_EQUALS = /[ \t]=[ \t]+$/;
/** A release of a package, as a manifest names one beside it. */
const VERSION = /^"(?:[\^~]|[<>]=?)?\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[A-Za-z0-9.]{1,20})?"$/;
const PASSWORD_NAME = /pass(?:word|wd|phrase|code|(?![a-z]))|pwd/i;
/** Whole words that only end like a password’s name: the packages so named have versions like any other. */
const ONLY_ENDS_IN_PASS = /(?<![a-z])(?:bypass|compass)(?![a-z])/gi;

/** A header, or a line of a screen or a file: `Name: value`. */
const LABELLED = new RegExp(
  String.raw`((?:^|[\n"'{,;]|\s-H)[ \t]*[\w-]{0,64}?${SECRET}[\w-]{0,64}["']?[ \t]*:(?!${NAMES_ONLY})[ \t]*)(?!//)("(?:\\.|[^"\\\n])*"|'[^'\n]*'|[^\n"']+)`,
  'gi',
);
/** With spaces around it, an `=` that only compares, or makes an arrow, is left alone. */
const EQUALS = String.raw`(?:=[ \t]{0,16}|[ \t]{1,16}=(?![=>~])[ \t]{0,16})`;
const ASSIGNED = new RegExp(
  String.raw`((?:^|[?&#;=\s"'\x60{,])[\w.-]{0,64}?${SECRET}[\w.-]{0,64}${EQUALS})("[^"]*"|'[^']*'|[^\s&#"'\x60;|]+)`,
  'gi',
);
/** A name and its value in JSON written inside a text, however often its quotes are escaped. */
const ESCAPED_LABELLED = new RegExp(
  String.raw`(\\{1,16}(["'])[\w-]{0,64}?${SECRET}[\w-]{0,64}\\{1,16}\2[ \t]*[:=][ \t]*\\{1,16}\2)(?!\\{1,16}\2)([^\n]{1,4096}?)(?=\\{1,16}\2)`,
  'gi',
);
/** A variable as PowerShell sets one: `$env:NAME = value`. */
const SHELL_VARIABLE =
  /(\$(?:env:(\w+)|\{env:([^}\n]{1,200})\})[ \t]*\+?=(?!=)[ \t]*)("(?:`[\s\S]|""|[^"`]){0,4096}"|'(?:''|[^']){0,4096}'|[^\s;|&"']+)/gi;

/** What parts two words of a command: blanks, or a line carried on. */
export const BLANK = String.raw`(?:[ \t]|\\\r?\n)`;
/** A text in quotes written escaped, inside another: it may hold what would end a command. */
const IN_ESCAPED_QUOTES = String.raw`\\{1,16}"[^"\\\n]{0,1000}\\{1,16}"|\\{1,16}'[^'\\\n]{0,1000}\\{1,16}'`;
/** One argument as it is typed. */
const ARGUMENT = String.raw`(${IN_ESCAPED_QUOTES}|"[^"\n]*"|'[^'\n]*'|[^\s;|&"']+)`;
/** One word as a shell reads it: quoted parts, which may hold anything, and bare characters, run together. */
const SHELL_WORD = String.raw`(?:\\[^\r\n]|"(?:\\[\s\S]|[^"\\\n]){0,1000}"|'[^'\n]{0,1000}'|[^\s|;&"'\\]){1,200}`;
/** What may stand between a program and its flag: all of one command, its quoted parts whole. */
const SAME_COMMAND = String.raw`(?:\\(?:\r?\n|[^\r\n])|"(?:\\[\s\S]|[^"\\\n]){0,200}"|'[^'\n]{0,200}'|[^\n;|&"'\\]){0,200}?`;
/** The same without reading quotes: what an unmatched one would leave unread. */
const ANY_OF_THE_COMMAND = String.raw`(?:\\\r?\n|[^\n;|&]){0,200}?`;
/** The same for quotes written escaped, inside another text. Its two kinds start differently, so it never backtracks far. */
const ESCAPED_QUOTES = String.raw`(?:\\{1,16}"[^"\\\n]{0,200}\\{1,16}"|\\\r?\n|[^\n;|&"\\]){0,200}?`;
/** The three readings of what stands between a program and its flag. */
export const COMMAND_GAPS: readonly string[] = [SAME_COMMAND, ESCAPED_QUOTES, ANY_OF_THE_COMMAND];
/** Clients that take a password on their command line. */
const PASSWORD_ARGUMENTS: readonly RegExp[] = COMMAND_GAPS.flatMap((between) => [
  String.raw`(\b(?:mysql|mysqldump|mysqladmin|mariadb(?:-dump)?)\b${between}${BLANK}-p)`,
  String.raw`(\bredis-cli\b${between}${BLANK}-a${BLANK}{1,8})`,
])
  .concat(String.raw`(\bsshpass${BLANK}{1,8}-p${BLANK}{0,8})`)
  .map((before) => new RegExp(`${before}${ARGUMENT}`, 'g'));
/** What is written out for a command that reads a secret from what is piped to it. */
const PIPED: readonly RegExp[] = [
  String.raw`${SHELL_WORD}(?:[ \t]{1,8}${SHELL_WORD}){0,20}`,
  IN_ESCAPED_QUOTES,
  // Whatever the quotes, all that stands before the pipe.
  String.raw`[^|;&\n]{0,1000}?[^\s|;&]`,
].map(
  (value) =>
    new RegExp(
      String.raw`(\b(?:echo|printf)(?:[ \t]{1,8}(?:-[neE]{1,3}|'%s(?:\\n)?'|"%s(?:\\n)?"))*[ \t]{1,8})(${value})(?=${BLANK}{0,8}\|[^|\n;&]{0,200}?(?:--password-stdin|--token-stdin|--with-token|\bsudo[ \t]+-S\b|\bchpasswd\b))`,
      'g',
    ),
);

/**
 * A user name or password written into an address. A password may hold any character but a space, so all up to the last
 * `@` of the run is hidden, unless what follows `://` reads as a host and port with a path or a query after it: a parser
 * gives up on such a password. Hiding too much only asks the person. Bounded, so a long run of addresses stays quick.
 */
const ADDRESS_SIGN_IN =
  /\b([a-z][a-z0-9+.-]{0,30}:\/\/)(?![^\s/?#@:]{0,300}(?::\d{0,5})?[/?#])\S{0,4096}@/gi;
/** A run that may be an address: it names a user, or has a query or a fragment with a value. */
const ADDRESS_RUN = /[^\s"'<>\x60]+/g;
const WITH_SCHEME = /^(?:[a-z][a-z0-9+.-]*:(?:\/\/|\\\\)|(?:https?|ftps?|wss?):)/i;
const WITH_PASSWORD = /^(?!mailto:)[^/@:?#]+:[^@]+@/i;
const ASKS = /[?#][^=?#]*=/;
/** Stands where a value was while an address is written again, as it takes no brackets. */
const MARK = 'CUBO-HIDDEN-VALUE';

/** A request as the reviewer is sent it. */
export type SentAction = {
  readonly text: string;
  /** Every text it holds as it came, and the whole as sent: for telling a reason that quotes one. */
  readonly words: readonly string[];
  /** Something was kept from the model, so that it finds no rule says nothing. */
  readonly hidden: boolean;
  /** It held characters that show nothing or reorder text, written out. */
  readonly invisible: boolean;
};

/** What was found while one request was written out. */
type Found = { hidden: boolean; invisible: boolean };

/**
 * What the rule reviewer is sent of a request: the names of a program's variables and no value but the few that only say
 * how it runs, nothing that
 * follows a name like a secret's, no sign-in of an address, and every character that does not show written out.
 */
@Injectable()
export class ReviewRedaction {
  constructor(
    private readonly secrets: PayloadSecrets,
    private readonly written: WrittenOutTexts,
  ) {}

  sent(value: object, officeSecrets: readonly string[]): SentAction {
    const words: string[] = [];
    const found: Found = { hidden: false, invisible: false };
    const shown = (text: string) => {
      words.push(text);
      return this.shown(text, officeSecrets, found);
    };
    const replaced = (key: string, part: unknown): unknown => {
      if (this.namesItsValue(key)) return this.byName(key, part, shown, found);
      if (typeof part === 'string') return shown(part);
      if (Array.isArray(part)) return this.afterFlags(part, found);
      if (!this.isRecord(part)) return part;
      const record = this.namedValue(part, found);
      // A name with something to hide cannot stay a name: two could become one and drop a value. Written as pairs,
      // each name is hidden like any other text and all are kept.
      if (Object.keys(record).every((name) => shown(name) === name)) return record;
      // Each value is hidden for its name first: in a pair, the name no longer stands over it.
      return Object.entries(record).map(([name, held]) => [
        name,
        this.byName(name, held, shown, found),
      ]);
    };
    const text = JSON.stringify(value, replaced);
    return { text, words: [...words, text], ...found };
  }

  /** Whether what is held under this name is hidden for the name alone. */
  private namesItsValue(name: string): boolean {
    return VARIABLES_KEY.test(name) || SECRET_NAME.test(name);
  }

  private byName(
    name: string,
    held: unknown,
    shown: (text: string) => string,
    found: Found,
  ): unknown {
    if (VARIABLES_KEY.test(name)) return this.variables(held, shown, found);
    return SECRET_NAME.test(name) ? this.withheld(held, found) : held;
  }

  /** One text, with what goes to no model hidden. */
  private shown(text: string, officeSecrets: readonly string[], found: Found): string {
    if (text === HIDDEN) return text;
    const known = this.secrets.hideKnown(text, officeSecrets);
    found.hidden ||= known !== text;
    const assigned = this.assignments(this.shellVariables(known, found), found);
    const result = this.addresses(this.named(assigned, found), found);
    const written = this.written.writtenOut(result);
    found.invisible ||= written !== result;
    return written;
  }

  /**
   * The value of every variable written before a command, or anywhere under a name in capitals. A value is read only for
   * those, so one left alone takes nothing that follows it out of sight, such as an assignment after an apostrophe.
   */
  private assignments(text: string, found: Found): string {
    let result = '';
    let copied = 0;
    let end = -1;
    for (const { 0: head, 1: name = '', index: at } of text.matchAll(ASSIGNMENT)) {
      if (at < end) continue;
      const before = text.slice(Math.max(0, at - 16), at);
      const follows = end >= 0 && at - end <= 16 && text.slice(end, at).trim() === '';
      if (!CAPITALS.test(name) && !follows && !BEFORE_ASSIGNMENT.test(before)) continue;
      const start = at + head.length;
      VALUE.lastIndex = start;
      const value = VALUE.exec(text)?.[0];
      if (value === undefined) continue;
      end = start + value.length;
      if (REFERENCE.test(value) || value === HIDDEN || this.shownAsIs(name, value)) continue;
      found.hidden ||= !this.harmless(name, value);
      result += `${text.slice(copied, start)}${HIDDEN}`;
      copied = end;
    }
    return result + text.slice(copied);
  }

  /** The value given to each variable of PowerShell, whatever its name. */
  private shellVariables(text: string, found: Found): string {
    return text.replace(
      SHELL_VARIABLE,
      (all, before: string, plain: string | undefined, braced: string, value: string) => {
        const name = plain ?? braced;
        if (REFERENCE.test(value) || value === HIDDEN || this.shownAsIs(name, value)) return all;
        found.hidden ||= !this.harmless(name, value);
        return `${before}${HIDDEN}`;
      },
    );
  }

  /** What follows a name like a secret’s: a flag, a header, a line or a parameter. */
  private named(text: string, found: Found): string {
    const hide = (all: string, before: string, value: string) => {
      if (REFERENCE.test(value) || value.startsWith(HIDDEN) || MEMBER_ALONE.test(value)) return all;
      found.hidden = true;
      return `${before}${HIDDEN}`;
    };
    const argued = [...PIPED, ...PASSWORD_ARGUMENTS].reduce(
      (result, shape) => result.replace(shape, hide),
      text,
    );
    return argued
      .replace(ESCAPED_LABELLED, (all, before: string, _quote: string, value: string) =>
        hide(all, before, value),
      )
      .replace(FLAG, hide)
      .replace(USER_FLAG, (all, before: string, value: string) =>
        NUMBERS.test(`${before.split(/[\s=]+/).at(-1)}${value}`) ? all : hide(all, before, value),
      )
      .replace(LABELLED, (all, before: string, value: string) =>
        VERSION.test(value) &&
        before.includes('"') &&
        !PASSWORD_NAME.test(before.replace(ONLY_ENDS_IN_PASS, ''))
          ? all
          : hide(all, before, value),
      )
      .replace(ASSIGNED, (all, before: string, value: string, at: number, whole: string) =>
        this.writtenAsCode(before, value, whole.slice(at + before.length))
          ? all
          : hide(all, before, value),
      );
  }

  /**
   * Whether what is assigned holds no value of its own: the code read from it takes all that would be hidden, so nothing
   * after a comma goes unread. Never for a name like a password’s, whatever it looks like.
   */
  private writtenAsCode(before: string, value: string, rest: string): boolean {
    if (!SPACED_EQUALS.test(before) || PASSWORD_NAME.test(before)) return false;
    NO_VALUE_IN_CODE.lastIndex = 0;
    const code = NO_VALUE_IN_CODE.exec(rest)?.[0];
    return code !== undefined && CLOSING.test(value.slice(code.length));
  }

  /** The sign-in of an address and the values of its secret parameters, as a browser would read it. */
  private addresses(text: string, found: Found): string {
    const signedOut = text.replace(ADDRESS_SIGN_IN, `$1${HIDDEN}@`);
    found.hidden ||= signedOut !== text;
    return signedOut.replace(ADDRESS_RUN, (run) => {
      const read = this.addressShown(run);
      found.hidden ||= read !== undefined;
      return read ?? run;
    });
  }

  /** An address written again without what it may not say; none where there is nothing to take out. */
  private addressShown(run: string): string | undefined {
    const bare = !WITH_SCHEME.test(run);
    if (bare && !WITH_PASSWORD.test(run) && !ASKS.test(run)) return undefined;
    if (!run.includes('@') && !ASKS.test(run)) return undefined;
    const path = run.startsWith('/');
    const given = bare ? `http://${path ? 'path.invalid' : ''}${run}` : run;
    if (!URL.canParse(given)) return undefined;
    const address = new URL(given);
    let taken = false;
    // With no scheme, a name alone is a mail address or a repository; with a password it is a sign-in.
    if (address.username || address.password) {
      const signIn = !bare || address.password !== '';
      if (signIn && address.username !== encodeURIComponent(HIDDEN)) {
        address.username = MARK;
        address.password = '';
        taken = true;
      }
    }
    // Changed apart from the address, which would be written again at every change.
    const parameters = new URLSearchParams(address.search);
    const query = this.withoutSecrets(parameters);
    if (query) address.search = parameters.toString();
    const fragment = new URLSearchParams(address.hash.slice(1));
    const inFragment = this.withoutSecrets(fragment);
    if (inFragment) address.hash = fragment.toString();
    if (!taken && !query && !inFragment) return undefined;
    const href = address.href.replaceAll(MARK, HIDDEN);
    return bare ? href.replace(path ? 'http://path.invalid' : 'http://', '') : href;
  }

  private withoutSecrets(parameters: URLSearchParams): boolean {
    const names = [...parameters]
      .filter(
        ([name, value]) =>
          ADDRESS_NAME.test(name) && value !== '' && value !== HIDDEN && !REFERENCE.test(value),
      )
      .map(([name]) => name);
    for (const name of names) parameters.set(name, MARK);
    return names.length > 0;
  }

  /** The variables of a program, whatever shape they come in: their names, and no value. */
  private variables(value: unknown, shown: (text: string) => string, found: Found): unknown {
    // A text returned for a key is not walked again, so it is read here as any other.
    if (typeof value === 'string') return shown(this.variableText(value, found));
    if (Array.isArray(value))
      return value.map((item, index) => this.listed(item, value[index - 1], found));
    if (!this.isRecord(value)) return value;
    const entries = Object.entries(value).map(([name, held]) => [
      name,
      Array.isArray(held) ? this.variables(held, shown, found) : this.valueOf(name, held, found),
    ]);
    const unfit = Object.keys(value).some((name) => shown(name) !== name);
    return unfit ? entries : Object.fromEntries(entries);
  }

  private shownAsIs(name: string, held: unknown): boolean {
    if (typeof held !== 'string' && typeof held !== 'number') return false;
    return SHOWN_VARIABLES.includes(name) && SHOWN_VALUE.test(String(held));
  }

  /** Whether keeping this value from the model takes nothing from what it judges. */
  private harmless(name: string, held: unknown): boolean {
    return HARMLESS_VARIABLES.includes(name) && PLAIN.test(String(held));
  }

  /** `NAME=value`, once or several times over; a text with no `=` gives no variable a value. */
  private variableText(text: string, found: Found): string {
    const at = text.indexOf('=');
    if (at < 0) return text;
    const name = text.slice(0, at);
    const held = text.slice(at + 1);
    return `${name}=${this.valueOf(name, held, found)}`;
  }

  /**
   * One variable of a list: `NAME=value`, a name alone, or a record of the two. Anything else is a form the office does
   * not know, and is kept whole from the model.
   */
  private listed(item: unknown, before: unknown, found: Found): unknown {
    if (typeof item === 'string') {
      if (item.includes('=')) return this.variableText(item, found);
      // A name passed on as it is; any other text alone may be a value.
      if (REFERENCE.test(item) || this.passedOn(item, before)) return item;
    }
    return this.isRecord(item) ? this.variable(item, found) : this.withheld(item, found);
  }

  /**
   * Whether a text alone in a list is the name of a variable: written as one is, and not what a list of names and values
   * would hold after a secret’s name, or as a key with its digits.
   */
  private passedOn(item: string, before: unknown): boolean {
    if (!CAPITALS.test(item) || (/\d/.test(item) && !item.includes('_'))) return false;
    return typeof before !== 'string' || before.includes('=') || !SECRET_NAME.test(before);
  }

  /** A variable given as a record: the name it gives is kept, and everything else is taken for its value. */
  private variable(item: object, found: Found): unknown {
    const name = this.nameIn(item);
    const naming = 'name' in item && typeof item.name === 'string' ? 'name' : 'key';
    const entries = Object.entries(item).map(([key, held]) =>
      name !== undefined && key === naming
        ? [key, held]
        : [key, this.valueOf(name ?? key, held, found)],
    );
    return Object.fromEntries(entries);
  }

  private valueOf(name: string, held: unknown, found: Found): unknown {
    if (held === null || typeof held === 'boolean') return held;
    if (typeof held === 'string' && (held === HIDDEN || held === '' || REFERENCE.test(held)))
      return held;
    if (this.shownAsIs(name, held)) return held;
    found.hidden ||= !this.harmless(name, held);
    return HIDDEN;
  }

  /** What is held under a name like a secret's. */
  private withheld(value: unknown, found: Found): unknown {
    if (value === null || typeof value === 'boolean' || value === '' || value === HIDDEN)
      return value;
    found.hidden = true;
    return HIDDEN;
  }

  /** `{ name: "password", value }`, as a form or a list of settings gives one. */
  private namedValue(record: object, found: Found): object {
    const name = this.nameIn(record);
    if (name === undefined || !SECRET_NAME.test(name) || !('value' in record)) return record;
    return { ...record, value: this.withheld(record.value, found) };
  }

  private nameIn(record: object): string | undefined {
    if ('name' in record && typeof record.name === 'string') return record.name;
    return 'key' in record && typeof record.key === 'string' ? record.key : undefined;
  }

  /** The arguments of a program: the one after a flag named like a secret's is its value. */
  private afterFlags(items: readonly unknown[], found: Found): readonly unknown[] {
    return items.map((item, index) => {
      const flag = items[index - 1];
      if (typeof item !== 'string' || typeof flag !== 'string' || item.startsWith('-')) return item;
      if (SECRET_FLAG.test(flag)) return this.withheld(item, found);
      if (flag !== '-u' && flag !== '--user') return item;
      if (NUMBERS.test(item) || !USER_AND_PASSWORD.test(item)) return item;
      found.hidden = true;
      return item.replace(USER_AND_PASSWORD, `$1${HIDDEN}`);
    });
  }

  private isRecord(value: unknown): value is object {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
