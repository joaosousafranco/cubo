import { Injectable } from '@nestjs/common';

type Word = {
  /** As the shell would read it, without its quotes. */
  value: string;
  /** Where it starts and ends in the line. */
  readonly start: number;
  end: number;
  /** Written without quotes, as one quoted text, or both ways. */
  form: 'bare' | 'quoted' | 'mixed';
};

type Span = { readonly start: number; readonly end: number };

type Piece = { readonly start: number; end: number; readonly words: Word[] };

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

/** What a shell reads as more than a word outside quotes. */
const OUTSIDE_QUOTES = /[^\t\x20-\x7e]|[$`(){}\\<>]/;

/** What a shell still reads inside double quotes. */
const INSIDE_DOUBLE_QUOTES = /[$`!\\]/;

const SEARCH_OPTION = /^(?:-[rRnilcowEFhHqsI]+$|--(?:include|exclude|exclude-dir)=)/;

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
  '--since',
  '--staged',
  '--stat',
  '--tags',
  '--until',
  '--verify',
]);

/** A remote that is itself a command. */
const COMMAND_REMOTE = /ext::/;

const COMMIT_SWITCHES = new Set(['-a', '-q', '-s', '--amend']);

const MESSAGE_OPTIONS = new Set(['-m', '-am', '--message']);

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
    const pieces = this.scan(command);
    if (!pieces?.every((piece) => this.listed(piece))) return undefined;
    return pieces.map((piece) => this.textOf(command, piece));
  }

  private scan(line: string): readonly Piece[] | undefined {
    const pieces: Piece[] = [];
    let piece: Piece | undefined;
    let word: Word | undefined;
    let at = 0;
    const endWord = () => {
      word = undefined;
    };
    const endPiece = () => {
      endWord();
      piece = undefined;
    };
    const open = () => {
      if (piece) return piece;
      piece = { start: at, end: at, words: [] };
      pieces.push(piece);
      return piece;
    };
    const add = (value: string, length: number, quoted: boolean) => {
      const current = open();
      if (word) {
        word.form = quoted || word.form !== 'bare' ? 'mixed' : 'bare';
      } else {
        word = { value: '', start: at, end: at, form: quoted ? 'quoted' : 'bare' };
        current.words.push(word);
      }
      word.value += value;
      at += length;
      word.end = at;
      current.end = at;
    };

    while (at < line.length) {
      const char = line.charAt(at);
      const next = line.charAt(at + 1);
      if (char === ' ' || char === '\t') {
        endWord();
        at += 1;
      } else if (char === '\n' || char === ';') {
        endPiece();
        at += 1;
      } else if (char === '|' || char === '&') {
        if (char === '&' && next !== '&') return undefined;
        if (next === '&' && char === '|') return undefined;
        endPiece();
        at += next === char ? 2 : 1;
      } else if (char === '"' || char === "'") {
        const close = line.indexOf(char, at + 1);
        if (close < 0) return undefined;
        const value = line.slice(at + 1, close);
        const read = char === '"' ? INSIDE_DOUBLE_QUOTES.test(value) : value.includes('\\');
        if (read) return undefined;
        add(value, close + 1 - at, true);
      } else if (!word && this.matchAt(REDIRECT, line, at)) {
        // A redirect before the command hides which command it is.
        if (!piece) return undefined;
        at += this.matchAt(REDIRECT, line, at)!.length;
        piece.end = at;
      } else if (!piece && this.matchAt(NOTE, line, at)) {
        const note = this.noteAt(line, at);
        if (!note) return undefined;
        pieces.push(note.piece);
        at = note.next;
      } else if (OUTSIDE_QUOTES.test(char) || (char === '#' && !word)) {
        return undefined;
      } else {
        add(char, 1, false);
      }
    }
    return pieces;
  }

  private matchAt(pattern: RegExp, line: string, at: number): string | undefined {
    pattern.lastIndex = at;
    return pattern.exec(line)?.[0];
  }

  /** The note that starts there, without its body, and where the line goes on after the word that ends it. */
  private noteAt(
    line: string,
    at: number,
  ): { readonly piece: Piece; readonly next: number } | undefined {
    NOTE.lastIndex = at;
    const [header, , tag] = NOTE.exec(line)!;
    let start = at + header.length;
    while (start <= line.length) {
      const newline = line.indexOf('\n', start);
      const end = newline < 0 ? line.length : newline;
      if (line.slice(start, end) === tag) {
        const word: Word = { value: 'cat', start: at, end: at + 3, form: 'bare' };
        return {
          piece: { start: at, end: at + header.trimEnd().length, words: [word] },
          next: end,
        };
      }
      start = end + 1;
    }
    return undefined;
  }

  private listed({ words }: Piece): boolean {
    const [program, subcommand] = words;
    if (program?.form !== 'bare') return false;
    if (program.value !== 'git') return PROGRAMS.has(program.value);
    if (words.some(({ value }) => this.mayRunOrWrite(value))) return false;
    return subcommand?.form === 'bare' && GIT_SUBCOMMANDS.has(subcommand.value);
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

  private ignored({ words }: Piece): readonly Span[] {
    if (words[0]?.value === 'grep') return this.searchPattern(words.slice(1));
    if (words[0]?.value === 'git' && words[1]?.value === 'commit') {
      return this.commitMessages(words.slice(2));
    }
    return [];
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
      if (!MESSAGE_OPTIONS.has(value) || message?.form !== 'quoted') return [];
      if (message.value.startsWith('-')) return [];
      messages.push(message);
      index += 1;
    }
    return messages;
  }
}
