import type { TextCut } from '@cubo/contract/contract/OfficeSnapshot';
import type { TFunction } from 'i18next';

/** A text the office cut, saying how much it left out; the text itself where nothing was. */
export function cutText(t: TFunction, text: string, more?: number): string {
  return more ? `${text}${t('drawer.cut', { count: more })}` : text;
}

/** The same, at each place a longer text was cut. */
export function cutDetail(t: TFunction, text: string, cuts: readonly TextCut[] = []): string {
  // From the last place to the first, so that what is added never moves a place still to come.
  return cuts.reduceRight(
    (shown, { at, more }) => cutText(t, shown.slice(0, at), more) + shown.slice(at),
    text,
  );
}
