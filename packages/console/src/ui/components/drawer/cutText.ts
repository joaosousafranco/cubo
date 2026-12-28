import type { TFunction } from 'i18next';

/** A text the office cut, with what says how much was left off, in the reader's language. */
export function cutText(t: TFunction, text: string, more?: number): string {
  return more ? `${text}${t('drawer.cut', { count: more })}` : text;
}
