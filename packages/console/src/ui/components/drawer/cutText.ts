import type { TFunction } from 'i18next';

/**
 * A text the office cut, with what says how much was left off, in the reader's language: after its end, or at `at` where
 * what was left out is from its middle.
 */
export function cutText(t: TFunction, text: string, more?: number, at?: number): string {
  if (!more) return text;
  if (at === undefined) return `${text}${t('drawer.cut', { count: more })}`;
  const marker = t('drawer.cutMiddle', { count: more });
  return `${text.slice(0, at)}\n\n${marker}\n\n${text.slice(at)}`;
}

/** The most lines a title is drawn on; what follows stays on the last, its breaks marked. */
const TITLE_LINES_MAX = 6;

/** The lines of a text that hold something to read. */
const linesOf = (text: string) =>
  text
    .split(/[\r\n]+/)
    .map((line) => line.trimEnd())
    .filter((line) => line !== '');

/** The same text for a place with one line: a line break is marked, so two lines never read as one. */
export function oneLine(text: string): string {
  return linesOf(text)
    .map((line) => line.trimStart())
    .join(' ⏎ ');
}

/**
 * A title as a card draws it, all of it in sight: line breaks as they are, without empty lines that push what follows
 * away, and no more lines than a card holds, so it needs no box that scrolls part of it out of view.
 */
export function titleLines(text: string): string {
  const lines = linesOf(text);
  const last = oneLine(lines.slice(TITLE_LINES_MAX - 1).join('\n'));
  return [...lines.slice(0, TITLE_LINES_MAX - 1), ...(last ? [last] : [])].join('\n');
}

/** A name within `max` characters, ending in “…” when some were left off, never with half of a character. */
export function cutName(name: string, max: number): string {
  if (name.length <= max) return name;
  return `${name.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;
}
