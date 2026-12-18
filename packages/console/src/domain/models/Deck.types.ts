/**
 * A PowerPoint deck read for a preview: each slide as boxes in pixels (text with its runs, pictures, simple shapes,
 * tables) over its background. Enough to see what a deck says and how it is laid out; effects, charts and diagrams are
 * not drawn (a chart shows as a labelled box). Placeholders take their place, size and text style from the slide's
 * layout and master, colours from the theme, as PowerPoint does.
 */
export type Deck = {
  readonly width: number;
  readonly height: number;
  readonly slides: readonly Slide[];
  /** Object URLs of the pictures; revoke them when the deck is no longer shown. */
  readonly urls: readonly string[];
};

/** One slide: its background colour, an optional background picture, and what is drawn on it, bottom first. */
export type Slide = {
  readonly background: string;
  readonly backgroundImage: string | null;
  readonly items: readonly Item[];
};

/** Where an item sits on its slide, in pixels; rotation in degrees, clockwise. */
export type Box = {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rotation: number;
  readonly flipH: boolean;
  readonly flipV: boolean;
};

/** The outlines a shape is drawn with; any other preset is drawn as a rectangle. */
export type Geometry = 'rect' | 'roundRect' | 'ellipse';

/** What a slide draws: a shape (with its text), a line, a picture, a table, or a box standing in for a chart or the like. */
export type Item =
  | {
      readonly kind: 'shape';
      readonly box: Box;
      readonly geometry: Geometry;
      readonly fill: string | null;
      readonly image: string | null;
      readonly line: Line | null;
      readonly text: TextBody | null;
    }
  | { readonly kind: 'line'; readonly box: Box; readonly line: Line }
  | { readonly kind: 'image'; readonly box: Box; readonly src: string }
  | {
      readonly kind: 'table';
      readonly box: Box;
      readonly columns: readonly number[];
      readonly rows: readonly TableRow[];
    }
  | { readonly kind: 'other'; readonly box: Box; readonly label: 'chart' | 'diagram' | 'object' };

/** A line or an outline: its CSS colour and its width in pixels. */
export type Line = {
  readonly color: string;
  readonly width: number;
};

/** The text in a shape or a table cell. */
export type TextBody = {
  readonly anchor: 'top' | 'middle' | 'bottom';
  /** Left, top, right, bottom, in pixels. */
  readonly inset: readonly [number, number, number, number];
  readonly paragraphs: readonly Paragraph[];
};

/** A paragraph, with its bullet (or its number, like "2.") already worked out. */
export type Paragraph = {
  readonly align: 'left' | 'center' | 'right' | 'justify';
  readonly level: number;
  readonly bullet: string | null;
  readonly spaceBefore: number;
  readonly spaceAfter: number;
  /** The paragraph's left margin and its first line's indent (negative: a hanging bullet), in pixels. */
  readonly marginLeft: number;
  readonly indent: number;
  readonly lineHeight: number;
  /** The size of an empty paragraph's line, in points. */
  readonly size: number;
  readonly runs: readonly Run[];
};

/** A stretch of text in one style; a line break is a run of "\n". */
export type Run = {
  readonly text: string;
  /** Points. */
  readonly size: number;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly color: string;
  readonly font: string | null;
};

/** A table row: its height in pixels and its cells, merged cells left out. */
export type TableRow = {
  readonly height: number;
  readonly cells: readonly TableCell[];
};

/** A table cell, spanning `span` columns. */
export type TableCell = {
  readonly text: TextBody;
  readonly fill: string | null;
  readonly span: number;
};
