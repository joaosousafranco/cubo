import { Injectable } from '@nestjs/common';

/** How long a command may be as the title of its tab, or of its refusal. */
export const TERMINAL_TITLE_MAX = 80;

/** The most of a terminal's output the office keeps, so a pane that opens late can show what came before. */
export const MAX_HISTORY_CHARS = 200_000;

/** Who opened a terminal tab: the user, or an agent working on a task. */
export type TerminalOpener =
  | { readonly kind: 'you' }
  | { readonly kind: 'agent'; readonly taskId: string; readonly name: string };

export type TerminalTab = {
  readonly id: string;
  readonly floorId: string;
  /** The tab's number on its floor, 1, 2, …: how agents and the user name it. */
  readonly number: number;
  readonly title: string;
  readonly openedBy: TerminalOpener;
  readonly status: 'running' | 'exited';
  readonly exitCode?: number;
  readonly createdAt: string;
};

/** What a terminal printed, numbered: each batch of output adds one to `seq`. */
export type TerminalHistory = { readonly text: string; readonly seq: number };

export const EMPTY_HISTORY: TerminalHistory = { text: '', seq: 0 };
const KEYS: Readonly<Record<string, string>> = {
  enter: '\r',
  tab: '\t',
  esc: '\u001b',
  backspace: '\u007f',
  up: '\u001b[A',
  down: '\u001b[B',
  right: '\u001b[C',
  left: '\u001b[D',
  space: ' ',
};

/** A terminal's output, title and input keys. */
@Injectable()
export class Terminal {
  appendOutput(history: TerminalHistory, data: string): TerminalHistory {
    const text = history.text + data;
    return {
      text: text.length > MAX_HISTORY_CHARS ? text.slice(-MAX_HISTORY_CHARS) : text,
      seq: history.seq + 1,
    };
  }

  /** The title a program gave its window (OSC 0 or 2), the last one in the output; undefined when it set none. */
  oscTitle(data: string): string | undefined {
    // biome-ignore lint/suspicious/noControlCharactersInRegex: OSC sequences are control characters
    const titles = [...data.matchAll(/\u001b\][02];([^\u0007\u001b]*)(?:\u0007|\u001b\\)/g)];
    const title = titles.at(-1)?.[1]?.trim();
    return title ? title : undefined;
  }

  /** Terminal output as plain text, for an agent to read: colours, cursor moves and titles dropped, line ends unified. */
  plainText(data: string): string {
    return (
      data
        // biome-ignore lint/suspicious/noControlCharactersInRegex: escape sequences are control characters
        .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
        // biome-ignore lint/suspicious/noControlCharactersInRegex: escape sequences are control characters
        .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
        // biome-ignore lint/suspicious/noControlCharactersInRegex: escape sequences are control characters
        .replace(/\u001b[=>@-_]/g, '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
    );
  }

  /** Keys as an agent writes them, `{ctrl-c}` or `{enter}` among plain text, as the bytes a terminal reads. */
  keysToInput(keys: string): string {
    return keys.replace(/\{([a-z]+(?:-[a-z])?)\}/gi, (whole, name: string) => {
      const lower = name.toLowerCase();
      const control = /^ctrl-([a-z])$/.exec(lower);
      if (control) return String.fromCharCode(control[1]!.charCodeAt(0) - 96);
      return KEYS[lower] ?? whole;
    });
  }
}
