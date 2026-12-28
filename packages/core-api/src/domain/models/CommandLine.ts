import { Injectable } from '@nestjs/common';

type Word = {
  /** As the shell would read it, without its quotes. */
  value: string;
  /** Where it starts and ends in the line. */
  readonly start: number;
  end: number;
  /** Written without quotes, as one quoted text, or both ways. */
  form: 'bare' | 'quoted' | 'mixed';
  /** Holds a text `cat` hands over, which only a commit may take as its message. */
  substituted?: true;
};

type Span = { readonly start: number; readonly end: number };

type Piece = { readonly start: number; end: number; readonly words: Word[] };

/** How far the reading of a line has got. */
type Reading = {
  readonly line: string;
  readonly pieces: Piece[];
  piece: Piece | undefined;
  word: Word | undefined;
  at: number;
};

/** The commands a line may be read piece by piece for: none of them runs another piece's text. */
const PROGRAMS = new Set(['cd', 'ls', 'cat', 'head', 'tail', 'wc', 'cut', 'grep', 'echo']);

const GIT_SUBCOMMANDS = new Set([
  'push',
  'commit',
  'add',
  'status',
  'log',
  'diff',
  'show',
  'fetch',
  'ls-remote',
  'rev-parse',
  'rev-list',
  'branch',
]);

/** The only redirects a plain line may hold: errors into the output, and output sent nowhere. */
const REDIRECT = /(?:2>&1|[12]?>>?[ \t]*\/dev\/null)(?=[ \t\n;|&]|$)/y;

/** A note written by a heredoc whose tag is quoted, so the shell reads none of it, with nothing else on its line. */
const NOTE =
  /cat[ \t]+>>?[ \t]*[A-Za-z0-9_./-]+\.(?:txt|md)[ \t]+<<[ \t]*(['"])([A-Za-z0-9_]+)\1[ \t]*\n/y;

/** How a double-quoted text opens that `cat` hands over from a heredoc with a quoted tag. */
const SUBSTITUTED = /"\$\(cat <<'([A-Za-z0-9_]+)'\n/y;

/**
 * What the body of such a text may not hold to be skipped. macOS's bash 3.2 looks for the end of `$(` without reading
 * the heredoc, so a quote or a bracket there could end it elsewhere; a control character is not text.
 */
const NOT_IN_SUBSTITUTED = /[^\t\n -~\u0080-\uFFFF]|['"(){}$`\\\u2018-\u201E]/;

/** What a shell reads as more than a word outside quotes. */
const OUTSIDE_QUOTES = /[^\t\x20-\x7e]|[$`(){}\\<>]/;

/** What a shell still reads inside double quotes. */
const INSIDE_DOUBLE_QUOTES = /[$`!\\]/;

/** How PowerShell opens a text that may run over lines. */
const AT_QUOTE = /@["']/;

/** Quotes to PowerShell, which may run a line a tool does not name it for. */
const CURLY_QUOTE = /[\u2018-\u201E]/;

/** The options of grep that take no word of their own, or hold their number. */
const SEARCH_OPTION =
  /^(?:-[rRnilcovwxEFhHqsI]+$|-[Am][0-9]+$|--line-number$|--color=never$|--(?:include|exclude|exclude-dir)=)/;

/**
 * The long options a git piece may be split with, each written in full: none names a program to run or a file to write.
 * Git takes many spellings of the others, so a piece with any other long option leaves the line whole.
 */
const GIT_OPTIONS = new Set([
  '--',
  '--abbrev-commit',
  '--abbrev-ref',
  '--all',
  '--amend',
  '--author',
  '--branches',
  '--cached',
  '--count',
  '--decorate',
  '--diff-filter',
  '--dry-run',
  '--exit-code',
  '--first-parent',
  '--follow',
  '--force',
  '--force-with-lease',
  '--format',
  '--graph',
  '--heads',
  '--is-inside-work-tree',
  '--list',
  '--max-count',
  '--merged',
  '--message',
  '--name-only',
  '--name-status',
  '--no-color',
  '--no-edit',
  '--no-merged',
  '--no-verify',
  '--numstat',
  '--oneline',
  '--porcelain',
  '--pretty',
  '--prune',
  '--quiet',
  '--recurse-submodules',
  '--reverse',
  '--set-upstream',
  '--short',
  '--show-current',
  '--show-toplevel',
  '--signoff',
  '--since',
  '--staged',
  '--stat',
  '--tags',
  '--until',
  '--verify',
]);

/** A remote that is itself a command. */
const COMMAND_REMOTE = /ext::/;

const COMMIT_SWITCHES = new Set([
  '-a',
  '-q',
  '-s',
  '--all',
  '--amend',
  '--no-edit',
  '--quiet',
  '--signoff',
]);

/** A message's option, alone or closing a cluster of switches that take no word. */
const MESSAGE_OPTION = /^(?:-[aqs]*m|--message)$/;

/**
 * A command line read piece by piece, only when every character of it is understood and every piece starts with a
 * command from a short list. It never guesses: a line it is unsure of has no pieces.
 */
@Injectable()
export class CommandLine {
  /**
   * The pieces of a plain line, each without the text that only says something: a search pattern, a commit message, the
   * body of a note. Nothing when the line is not plain.
   */
  pieces(command: string): readonly string[] | undefined {
    if (AT_QUOTE.test(command)) return undefined;
    const pieces = this.scan(command);
    const plain = pieces?.every((piece) => this.listed(piece) && this.substitutesMessages(piece));
    if (!pieces || !plain) return undefined;
    return pieces.map((piece) => this.textOf(command, piece));
  }

  private scan(line: string): readonly Piece[] | undefined {
    const reading: Reading = { line, pieces: [], piece: undefined, word: undefined, at: 0 };
    while (reading.at < line.length) {
      if (!this.step(reading)) return undefined;
    }
    return reading.pieces;
  }

  /** Reads what stands at the reading's place and moves past it; false when the line is not plain there. */
  private step(reading: Reading): boolean {
    const char = reading.line.charAt(reading.at);
    if (char === ' ' || char === '\t') {
      reading.word = undefined;
      reading.at += 1;
      return true;
    }
    if (char === '\n' || char === ';') {
      this.endPiece(reading, 1);
      return true;
    }
    if (char === '|' || char === '&') return this.operator(reading, char);
    const substituted = char === '"' ? this.matchAt(SUBSTITUTED, reading) : null;
    if (substituted) return this.substituted(reading, substituted);
    if (char === '"' || char === "'") return this.quoted(reading, char);
    const redirect = reading.word ? null : this.matchAt(REDIRECT, reading);
    if (redirect) return this.redirect(reading, redirect[0]);
    const note = reading.piece ? null : this.matchAt(NOTE, reading);
    if (note) return this.note(reading, note);
    if (OUTSIDE_QUOTES.test(char) || (char === '#' && !reading.word)) return false;
    this.take(reading, char, 1, false);
    return true;
  }

  private endPiece(reading: Reading, length: number): void {
    reading.word = undefined;
    reading.piece = undefined;
    reading.at += length;
  }

  private operator(reading: Reading, char: string): boolean {
    const next = reading.line.charAt(reading.at + 1);
    if (char === '&' && next !== '&') return false;
    if (char === '|' && next === '&') return false;
    this.endPiece(reading, next === char ? 2 : 1);
    return true;
  }

  private quoted(reading: Reading, quote: string): boolean {
    const close = reading.line.indexOf(quote, reading.at + 1);
    if (close < 0) return false;
    const value = reading.line.slice(reading.at + 1, close);
    const readByShell = quote === '"' ? INSIDE_DOUBLE_QUOTES.test(value) : value.includes('\\');
    if (readByShell || CURLY_QUOTE.test(value)) return false;
    this.take(reading, value, close + 1 - reading.at, true);
    return true;
  }

  /**
   * Adds a substituted text as one quoted word holding its body, when the tag stands alone on the line that ends the
   * body, `)"` opens the next, and the body is simple.
   */
  private substituted(reading: Reading, [header, tag]: RegExpExecArray): boolean {
    const { line, at } = reading;
    const start = at + header.length;
    const end = this.closingLine(line, start, tag!);
    if (end === undefined) return false;
    const after = end + tag!.length;
    const body = line.slice(start, end);
    if (!line.startsWith('\n)"', after) || NOT_IN_SUBSTITUTED.test(body)) return false;
    this.take(reading, body, after + 3 - at, true).substituted = true;
    return true;
  }

  private redirect(reading: Reading, text: string): boolean {
    // A redirect before the command hides which command it is.
    if (!reading.piece) return false;
    reading.at += text.length;
    reading.piece.end = reading.at;
    return true;
  }

  /** Adds what is written in the next `length` characters to the word being read, and moves past them. */
  private take(reading: Reading, value: string, length: number, quoted: boolean): Word {
    const { at } = reading;
    if (!reading.piece) {
      reading.piece = { start: at, end: at, words: [] };
      reading.pieces.push(reading.piece);
    }
    if (reading.word) {
      reading.word.form = quoted || reading.word.form !== 'bare' ? 'mixed' : 'bare';
    } else {
      reading.word = { value: '', start: at, end: at, form: quoted ? 'quoted' : 'bare' };
      reading.piece.words.push(reading.word);
    }
    reading.at += length;
    reading.word.value += value;
    reading.word.end = reading.at;
    reading.piece.end = reading.at;
    return reading.word;
  }

  private matchAt(pattern: RegExp, { line, at }: Reading): RegExpExecArray | null {
    pattern.lastIndex = at;
    return pattern.exec(line);
  }

  /** Adds a note as a piece without its body, and goes on after the word that ends it. */
  private note(reading: Reading, [header, , tag]: RegExpExecArray): boolean {
    const { line, at } = reading;
    const closing = this.closingLine(line, at + header.length, tag!);
    if (closing === undefined) return false;
    const word: Word = { value: 'cat', start: at, end: at + 3, form: 'bare' };
    reading.pieces.push({ start: at, end: at + header.trimEnd().length, words: [word] });
    reading.at = closing + tag!.length;
    return true;
  }

  /** Where the first line that is the tag alone starts, from `from` on; nothing when no line is. */
  private closingLine(line: string, from: number, tag: string): number | undefined {
    let start = from;
    while (start <= line.length) {
      const newline = line.indexOf('\n', start);
      const end = newline < 0 ? line.length : newline;
      if (line.slice(start, end) === tag) return start;
      start = end + 1;
    }
    return undefined;
  }

  private listed({ words }: Piece): boolean {
    const [program, subcommand] = this.withoutFolder(words);
    if (program?.form !== 'bare') return false;
    if (program.value !== 'git') return PROGRAMS.has(program.value);
    if (words.some(({ value }) => this.mayRunOrWrite(value))) return false;
    return subcommand?.form === 'bare' && GIT_SUBCOMMANDS.has(subcommand.value);
  }

  /** A git piece's words without the one `-C <folder>` that may follow `git`; any other piece's as they are. */
  private withoutFolder(words: readonly Word[]): readonly Word[] {
    const [program, option, folder, ...rest] = words;
    const named =
      program?.value === 'git' &&
      option?.form === 'bare' &&
      option.value === '-C' &&
      folder !== undefined &&
      !folder.value.startsWith('-');
    return named ? [program, ...rest] : words;
  }

  /** Whether a word of a git piece could make git run a command or write a file of its own. */
  private mayRunOrWrite(word: string): boolean {
    if (COMMAND_REMOTE.test(word)) return true;
    return word.startsWith('--') && !GIT_OPTIONS.has(word.replace(/=.*$/s, ''));
  }

  private textOf(line: string, piece: Piece): string {
    let text = '';
    let from = piece.start;
    for (const { start, end } of this.ignored(piece)) {
      text += `${line.slice(from, start)}''`;
      from = end;
    }
    return text + line.slice(from, piece.end);
  }

  private ignored(piece: Piece): readonly Span[] {
    const words = this.withoutFolder(piece.words);
    if (words[0]?.value === 'grep') return this.searchPattern(words.slice(1));
    return this.isCommit(words) ? this.commitMessages(words.slice(2)) : [];
  }

  private isCommit([program, subcommand]: readonly Word[]): boolean {
    return program?.value === 'git' && subcommand?.value === 'commit';
  }

  /** Whether every substituted text of a piece is a commit message that is skipped; anywhere else it may matter. */
  private substitutesMessages(piece: Piece): boolean {
    const substituted = piece.words.filter((word) => word.substituted);
    if (substituted.length === 0) return true;
    const skipped = this.ignored(piece);
    return (
      this.isCommit(this.withoutFolder(piece.words)) &&
      substituted.every((word) => skipped.includes(word))
    );
  }

  /** The first word that is not an option, when every option is one that takes no word of its own. */
  private searchPattern(words: readonly Word[]): readonly Span[] {
    const unknown = words.some(({ value }) => value.startsWith('-') && !SEARCH_OPTION.test(value));
    const pattern = words.find(({ value }) => !value.startsWith('-'));
    return unknown || !pattern ? [] : [pattern];
  }

  /** The quoted messages, when every other word of the commit is a switch that takes none. */
  private commitMessages(words: readonly Word[]): readonly Span[] {
    const messages: Span[] = [];
    for (let index = 0; index < words.length; index += 1) {
      const { value } = words[index]!;
      if (COMMIT_SWITCHES.has(value)) continue;
      const message = words[index + 1];
      if (!MESSAGE_OPTION.test(value) || message?.form !== 'quoted') return [];
      if (message.value.startsWith('-')) return [];
      messages.push(message);
      index += 1;
    }
    return messages;
  }
}
