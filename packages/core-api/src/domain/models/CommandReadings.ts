import { Injectable } from '@nestjs/common';

/** The quotes a shell takes off a word, PowerShell's curly ones included. */
const QUOTES = /["'\u2018-\u201E]/g;

const GIT = /(?<![A-Za-z0-9_])git /g;

/** The option that names a folder, which may be quoted, when what follows it does not start with a dash. */
const FOLDER_OPTION = /["']?-C["']? (?!["']?-)/y;

/** Stands for a folder that never ends: a quote is left open, or a backslash keeps nothing. */
const NO_END = -1;

/**
 * The ways a command's text is read by the limits. The folders git is told to work in say nothing of what it does there,
 * so a text is also read without them.
 */
@Injectable()
export class CommandReadings {
  /**
   * A text as written, and without its quotes and the folder git works in: each says the same command, and each that
   * differs from the others is given once. A backslash is read both ways: as part of a Windows path, and as what keeps a
   * space within a folder's name.
   */
  of(text: string): readonly string[] {
    const line = text.replace(/\s+/g, ' ');
    const unfolded = [false, true].map((escapes) => this.withoutFolders(line, escapes));
    const reads = [line, ...unfolded].flatMap((read) => [read, read.replace(QUOTES, '')]);
    return [...new Set(reads)];
  }

  /**
   * A line without the folders that follow each `git`. Where a folder ends is kept for every place read on the way, so
   * the line is gone through once, however many times a folder is looked for in it.
   */
  private withoutFolders(line: string, escapes: boolean): string {
    const ends = new Map<number, number>();
    let text = '';
    let kept = 0;
    for (const { 0: git, index } of line.matchAll(GIT)) {
      // A `git` within a folder already left out goes with it.
      if (index < kept) continue;
      const start = index + git.length;
      let end = start;
      for (let next: number | undefined = start; next !== undefined; ) {
        end = next;
        next = this.afterFolder(line, end, escapes, ends);
      }
      if (end === start) continue;
      text += line.slice(kept, start);
      kept = end;
    }
    return text + line.slice(kept);
  }

  /** Where what follows a folder option and its folder starts; nothing where they do not stand at `from`. */
  private afterFolder(
    line: string,
    from: number,
    escapes: boolean,
    ends: Map<number, number>,
  ): number | undefined {
    FOLDER_OPTION.lastIndex = from;
    if (!FOLDER_OPTION.test(line)) return undefined;
    const folder = FOLDER_OPTION.lastIndex;
    const end = this.folderEnd(line, folder, escapes, ends);
    return end === NO_END || end === folder ? undefined : end + 1;
  }

  /** The space that ends a folder read from `from`: the first one that no quote or backslash keeps. */
  private folderEnd(
    line: string,
    from: number,
    escapes: boolean,
    ends: Map<number, number>,
  ): number {
    const passed: number[] = [];
    let at = from;
    let end = ends.get(at);
    while (end === undefined) {
      if (line.charAt(at) === ' ') {
        end = at;
      } else {
        passed.push(at);
        at = this.afterCharacter(line, at, escapes);
        end = at === NO_END ? NO_END : ends.get(at);
      }
    }
    for (const place of passed) ends.set(place, end);
    return end;
  }

  /** Where reading goes on after what stands at `at`: one character, a quoted text, or what a backslash keeps. */
  private afterCharacter(line: string, at: number, escapes: boolean): number {
    const char = line.charAt(at);
    if (char === '"' || char === "'") {
      const close = line.indexOf(char, at + 1);
      return close < 0 ? NO_END : close + 1;
    }
    const length = escapes && char === '\\' ? 2 : 1;
    return char === '' || at + length > line.length ? NO_END : at + length;
  }
}
