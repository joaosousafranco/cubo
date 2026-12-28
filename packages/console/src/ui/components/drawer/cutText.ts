import type { TFunction } from 'i18next';

/** A text the office cut, with what says how much was left off, in the reader's language. */
export function cutText(t: TFunction, text: string, more?: number): string {
  return more ? `${text}${t('drawer.cut', { count: more })}` : text;
}

/** The same text for a place with one line: a line break is marked, so two lines never read as one. */
export function oneLine(text: string): string {
  return text.trim().replace(/\s*[\r\n]+\s*/g, ' ⏎ ');
}
