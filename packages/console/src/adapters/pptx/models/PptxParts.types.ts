import type { Paragraph } from '../../../domain/models/Deck.types';
import type { PptxPackage } from '../PptxPackage';

/** Where a relationship of a part points. */
export type Relation = {
  readonly type: string;
  readonly target: string;
};

/** A picture of the deck, with its MIME type. */
export type Picture = {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly type: string;
};

/** The colours and fonts the master's theme names. */
export type Theme = {
  readonly colors: ReadonlyMap<string, string>;
  readonly majorFont: string | null;
  readonly minorFont: string | null;
};

/** What colours are read against: the theme, and the master's mapping of names like tx1 to the theme's dk1. */
export type Palette = {
  readonly theme: Theme;
  readonly colorMap: ReadonlyMap<string, string>;
};

export type Rgb = readonly [number, number, number];

/** Everything a slide's shapes are read against. */
export type Context = Palette & {
  readonly pkg: PptxPackage;
  readonly layout: Element | null;
  readonly master: Element | null;
  /** The part whose relations a picture is looked up in. */
  readonly partName: string | null;
};

/** A fill as PowerPoint gives it: a colour, a picture, or neither when it says "no fill". */
export type Fill = { readonly color: string | null; readonly image: string | null };

/** A group's frame: its children's coordinates are in chOff/chExt and land in off/ext. */
export type Frame = {
  readonly x: number;
  readonly y: number;
  readonly sx: number;
  readonly sy: number;
  readonly cx: number;
  readonly cy: number;
};

/** A paragraph's style as its levels and runs build it up; margins left null fall back to the bullet's. */
export type Style = {
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
  font: string | null;
  align: Paragraph['align'];
  bullet: string | null;
  spaceBefore: number;
  spaceAfter: number;
  marginLeft: number | null;
  indent: number | null;
  lineHeight: number;
};
