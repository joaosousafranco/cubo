import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { DeckFailure } from './failures/DeckFailure';
import { openZip } from './Zip';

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

const EMU_PER_PX = 9525;
const PX_PER_PT = 96 / 72;
const px = (emu: string | null, fallback = 0): number => (emu ? Number(emu) / EMU_PER_PX : fallback);

// ------------------------------------------------------------------------------------------------------------- XML

const children = (el: Element | null | undefined): Element[] => (el ? [...el.children] : []);
const attributesOf = (el: Element | null): Attr[] => (el ? [...el.attributes] : []);
const kids = (el: Element | null, name: string): Element[] => children(el).filter((c) => c.localName === name);
const kid = (el: Element | null, name: string): Element | null =>
  children(el).find((c) => c.localName === name) ?? null;
const path = (el: Element | null, ...names: string[]): Element | null =>
  names.reduce<Element | null>((at, name) => kid(at, name), el);

/** An attribute by its local name (r:embed is "embed"), whatever its prefix. */
function attr(el: Element | null, name: string): string | null {
  for (const a of attributesOf(el)) if (a.localName === name) return a.value;
  return null;
}

const text = (el: Element | null, name: string, fallback = ''): string => attr(el, name) ?? fallback;
const num = (el: Element | null, name: string, fallback = 0): number => Number(attr(el, name) ?? fallback);
const flag = (value: string | null): boolean => value === '1' || value === 'true';

/** The relationship id an element points with (r:id), not its own id attribute; empty when it has none. */
function relationId(el: Element): string {
  for (const a of el.attributes) {
    if (a.localName === 'id' && (a.namespaceURI ?? '').includes('relationships')) return a.value;
  }
  return '';
}

/** A part's root element, or null when it is not well-formed XML. */
function parseXml(source: string): Element | null {
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  return doc.getElementsByTagName('parsererror').length > 0 ? null : doc.documentElement;
}

/** The first item that gives something, or null. */
function firstOf<T, R>(items: readonly T[], read: (item: T) => R | null): R | null {
  for (const item of items) {
    const found = read(item);
    if (found !== null) return found;
  }
  return null;
}

// ------------------------------------------------------------------------------------------------------- parts

type Relation = {
  readonly type: string;
  readonly target: string;
};

type Picture = {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly type: string;
};

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

const imageTypeOf = (name: string): string | null =>
  IMAGE_TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? null;

/** The deck's parts, parsed when first asked for, and its pictures, turned into object URLs when first drawn. */
class Package {
  private readonly parsed = new Map<string, Element | null>();
  private readonly shown = new Map<string, string | null>();
  readonly urls: string[] = [];

  constructor(
    private readonly texts: ReadonlyMap<string, string>,
    private readonly pictures: ReadonlyMap<string, Picture>,
  ) {}

  part(name: string | null): Element | null {
    if (name === null) return null;
    let found = this.parsed.get(name);
    if (found === undefined) {
      const source = this.texts.get(name);
      found = source === undefined ? null : parseXml(source);
      this.parsed.set(name, found);
    }
    return found;
  }

  relations(partName: string | null): Map<string, Relation> {
    const map = new Map<string, Relation>();
    if (partName === null) return map;
    const slash = partName.lastIndexOf('/');
    const folder = partName.slice(0, slash + 1);
    for (const r of kids(this.part(`${folder}_rels/${partName.slice(slash + 1)}.rels`), 'Relationship')) {
      const id = attr(r, 'Id');
      if (id === null || attr(r, 'TargetMode') === 'External') continue;
      map.set(id, { type: text(r, 'Type'), target: resolve(folder, text(r, 'Target')) });
    }
    return map;
  }

  related(partName: string | null, type: string): string | null {
    return firstOf([...this.relations(partName).values()], (r) => (r.type.endsWith(`/${type}`) ? r.target : null));
  }

  /** A picture as an object URL, made once; null when the deck has no such picture. */
  picture(name: string): string | null {
    let url = this.shown.get(name);
    if (url === undefined) {
      const picture = this.pictures.get(name);
      url = picture ? URL.createObjectURL(new Blob([picture.bytes], { type: picture.type })) : null;
      if (url) this.urls.push(url);
      this.shown.set(name, url);
    }
    return url;
  }
}

/** A relationship's target as a part name: relative to the folder of the part that points, or from the root. */
function resolve(folder: string, target: string): string {
  const out: string[] = [];
  for (const segment of (target.startsWith('/') ? target : folder + target).split('/')) {
    if (segment === '..') out.pop();
    else if (segment !== '.' && segment !== '') out.push(segment);
  }
  return out.join('/');
}

// ------------------------------------------------------------------------------------------------------- colours

type Theme = {
  readonly colors: ReadonlyMap<string, string>;
  readonly majorFont: string | null;
  readonly minorFont: string | null;
};

/** What colours are read against: the theme, and the master's mapping of names like tx1 to the theme's dk1. */
type Palette = {
  readonly theme: Theme;
  readonly colorMap: ReadonlyMap<string, string>;
};

type Rgb = readonly [number, number, number];

const PRESET_COLORS: Record<string, string> = {
  black: '000000',
  white: 'FFFFFF',
  red: 'FF0000',
  green: '008000',
  blue: '0000FF',
  yellow: 'FFFF00',
  gray: '808080',
  grey: '808080',
};

const schemeColor = (name: string, { theme, colorMap }: Palette): string | null =>
  theme.colors.get(colorMap.get(name) ?? name) ?? null;

/** The hex of a colour element, before its tints; null when it names no colour this reader knows. */
function hexOf(color: Element | undefined, palette: Palette): string | null {
  if (!color) return null;
  switch (color.localName) {
    case 'srgbClr':
      return attr(color, 'val');
    case 'schemeClr':
      return schemeColor(text(color, 'val'), palette);
    case 'sysClr':
      return attr(color, 'lastClr') ?? (attr(color, 'val') === 'window' ? 'FFFFFF' : '000000');
    case 'prstClr':
      return PRESET_COLORS[text(color, 'val')] ?? null;
    case 'scrgbClr':
      return ['r', 'g', 'b']
        .map((c) =>
          Math.round((num(color, c) / 100000) * 255)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('');
    default:
      return null;
  }
}

/** The CSS colour of a fill-like element (solidFill, a style reference, a gradient stop): its colour, with its tints. */
function colorOf(el: Element | null, palette: Palette): string | null {
  const color = children(el)[0];
  const hex = hexOf(color, palette);
  return hex === null ? null : withModifiers(hex, children(color));
}

const each = ([r, g, b]: Rgb, f: (c: number) => number): Rgb => [f(r), f(g), f(b)];

function withModifiers(hex: string, modifiers: readonly Element[]): string {
  const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16) / 255;
  let rgb: Rgb = [channel(0), channel(2), channel(4)];
  let alpha = 1;
  for (const m of modifiers) {
    const v = num(m, 'val') / 100000;
    switch (m.localName) {
      case 'lumMod':
      case 'lumOff': {
        const [h, s, l] = toHsl(rgb);
        rgb = fromHsl(h, s, m.localName === 'lumMod' ? l * v : Math.min(1, l + v));
        break;
      }
      case 'tint':
        rgb = each(rgb, (c) => c + (1 - c) * (1 - v));
        break;
      case 'shade':
        rgb = each(rgb, (c) => c * v);
        break;
      case 'alpha':
        alpha = v;
        break;
    }
  }
  const [r, g, b] = each(rgb, (c) => Math.round(Math.max(0, Math.min(1, c)) * 255));
  if (alpha < 1) return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function toHsl([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number) => {
    const x = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [hue(h + 1 / 3), hue(h), hue(h - 1 / 3)];
}

function readTheme(pkg: Package, masterName: string | null): Theme {
  const elements = path(pkg.part(pkg.related(masterName, 'theme')), 'themeElements');
  const colors = new Map<string, string>();
  for (const c of children(path(elements, 'clrScheme'))) {
    const value = attr(kid(c, 'srgbClr'), 'val') ?? attr(kid(c, 'sysClr'), 'lastClr');
    if (value) colors.set(c.localName, value);
  }
  const fonts = path(elements, 'fontScheme');
  return {
    colors,
    majorFont: attr(path(fonts, 'majorFont', 'latin'), 'typeface'),
    minorFont: attr(path(fonts, 'minorFont', 'latin'), 'typeface'),
  };
}

// ------------------------------------------------------------------------------------------------------- slides

/** Everything a slide's shapes are read against. */
type Context = Palette & {
  readonly pkg: Package;
  readonly layout: Element | null;
  readonly master: Element | null;
  /** The part whose relations a picture is looked up in. */
  readonly partName: string | null;
};

const PRESENTATION = 'ppt/presentation.xml';
const isXml = (name: string) => name.endsWith('.xml') || name.endsWith('.rels');

/** Reads a .pptx file's slides; a failure when the file is not a zip, is damaged, or holds no presentation. */
export async function readDeck(data: ArrayBuffer): Promise<Result<Deck, DeckFailure>> {
  const [zip, zipFailure] = openZip(data);
  if (zipFailure) return Fail(new DeckFailure(zipFailure.reason === 'not-a-zip' ? 'not-a-zip' : 'damaged'));
  const texts = new Map<string, string>();
  const pictures = new Map<string, Picture>();
  const decoder = new TextDecoder();
  for (const name of zip.names) {
    const type = imageTypeOf(name);
    if (!type && !isXml(name)) continue;
    const [bytes, failure] = await zip.read(name);
    if (failure) return Fail(new DeckFailure('damaged'));
    if (type) pictures.set(name, { bytes, type });
    else texts.set(name, decoder.decode(bytes));
  }

  const pkg = new Package(texts, pictures);
  const presentation = pkg.part(PRESENTATION);
  if (!presentation) return Fail(new DeckFailure('not-a-presentation'));
  const size = kid(presentation, 'sldSz');
  const relations = pkg.relations(PRESENTATION);
  const slides: Slide[] = [];
  for (const id of kids(kid(presentation, 'sldIdLst'), 'sldId')) {
    const relation = relations.get(relationId(id));
    if (relation) slides.push(readSlide(pkg, relation.target));
  }
  return Ok({ width: px(attr(size, 'cx'), 960), height: px(attr(size, 'cy'), 540), slides, urls: pkg.urls });
}

const showsMaster = (el: Element | null) => attr(el, 'showMasterSp') !== '0';

function readSlide(pkg: Package, slideName: string): Slide {
  const slide = pkg.part(slideName);
  const layoutName = pkg.related(slideName, 'slideLayout');
  const layout = pkg.part(layoutName);
  const masterName = pkg.related(layoutName, 'slideMaster');
  const master = pkg.part(masterName);
  const colorMap = new Map<string, string>();
  const override = path(slide, 'clrMapOvr', 'overrideClrMapping') ?? path(layout, 'clrMapOvr', 'overrideClrMapping');
  for (const a of [...attributesOf(kid(master, 'clrMap')), ...attributesOf(override)]) {
    colorMap.set(a.localName, a.value);
  }
  const base = { pkg, theme: readTheme(pkg, masterName), colorMap, layout, master };
  const at = (partName: string | null): Context => ({ ...base, partName });

  const background: Fill = firstOf(
    [
      [slide, slideName],
      [layout, layoutName],
      [master, masterName],
    ] as const,
    ([part, partName]) => readBackground(part, at(partName)),
  ) ?? { color: null, image: null };

  const items: Item[] = [];
  // What the master and the layout draw themselves (logos, bands), under the slide's own shapes; never their placeholders.
  if (showsMaster(layout) && showsMaster(slide)) {
    items.push(...readTree(path(master, 'cSld', 'spTree'), at(masterName), null, false));
  }
  if (showsMaster(slide)) items.push(...readTree(path(layout, 'cSld', 'spTree'), at(layoutName), null, false));
  items.push(...readTree(path(slide, 'cSld', 'spTree'), at(slideName), null, true));
  return {
    background: background.color ?? '#ffffff',
    backgroundImage: background.image,
    items,
  };
}

/** A fill as PowerPoint gives it: a colour, a picture, or neither when it says "no fill". */
type Fill = { readonly color: string | null; readonly image: string | null };

function readBackground(part: Element | null, ctx: Context): Fill | null {
  const bg = path(part, 'cSld', 'bg');
  const props = kid(bg, 'bgPr');
  const fill = props ? readFill(props, ctx) : { color: colorOf(kid(bg, 'bgRef'), ctx), image: null };
  return fill && (fill.color || fill.image) ? fill : null;
}

/** The fill the properties set, or null when they set none. */
function readFill(props: Element | null, ctx: Context): Fill | null {
  if (kid(props, 'noFill')) return { color: null, image: null };
  const solid = kid(props, 'solidFill') ?? path(props, 'gradFill', 'gsLst', 'gs');
  if (solid) return { color: colorOf(solid, ctx), image: null };
  const blip = path(props, 'blipFill', 'blip');
  return blip ? { color: null, image: pictureOf(blip, ctx) } : null;
}

function pictureOf(blip: Element | null, ctx: Context): string | null {
  const relation = ctx.pkg.relations(ctx.partName).get(text(blip, 'embed'));
  return relation ? ctx.pkg.picture(relation.target) : null;
}

/** A group's frame: its children's coordinates are in chOff/chExt and land in off/ext. */
type Frame = {
  readonly x: number;
  readonly y: number;
  readonly sx: number;
  readonly sy: number;
  readonly cx: number;
  readonly cy: number;
};

function boxOf(xfrm: Element | null, frame: Frame | null): Box | null {
  if (!xfrm) return null;
  const off = kid(xfrm, 'off');
  const ext = kid(xfrm, 'ext');
  let x = px(attr(off, 'x'));
  let y = px(attr(off, 'y'));
  let w = px(attr(ext, 'cx'));
  let h = px(attr(ext, 'cy'));
  if (frame) {
    x = frame.x + (x - frame.cx) * frame.sx;
    y = frame.y + (y - frame.cy) * frame.sy;
    w *= frame.sx;
    h *= frame.sy;
  }
  return {
    x,
    y,
    w,
    h,
    rotation: num(xfrm, 'rot') / 60000,
    flipH: attr(xfrm, 'flipH') === '1',
    flipV: attr(xfrm, 'flipV') === '1',
  };
}

/** The placeholder an item stands for, from its non-visual properties (always its first child). */
const placeholderOf = (el: Element): Element | null => path(el.firstElementChild, 'nvPr', 'ph');

function readTree(tree: Element | null, ctx: Context, frame: Frame | null, placeholders: boolean): Item[] {
  const items: Item[] = [];
  for (const el of children(tree)) {
    const ph = placeholderOf(el);
    if (ph && !placeholders) continue;
    switch (el.localName) {
      case 'sp': {
        const shape = readShape(el, ph, ctx, frame);
        if (shape) items.push(shape);
        break;
      }
      case 'pic': {
        const box = boxOf(path(el, 'spPr', 'xfrm'), frame) ?? inheritedBox(placeholderSources(ph, ctx), frame);
        const src = pictureOf(path(el, 'blipFill', 'blip'), ctx);
        if (box && src) items.push({ kind: 'image', box, src });
        break;
      }
      case 'cxnSp': {
        const box = boxOf(path(el, 'spPr', 'xfrm'), frame);
        const line = readLine(kid(el, 'spPr'), kid(el, 'style'), ctx) ?? { color: '#000000', width: 1 };
        if (box) items.push({ kind: 'line', box, line });
        break;
      }
      case 'grpSp': {
        const xfrm = path(el, 'grpSpPr', 'xfrm');
        const outer = boxOf(xfrm, frame);
        if (outer) {
          const chOff = kid(xfrm, 'chOff');
          const cw = px(attr(kid(xfrm, 'chExt'), 'cx'));
          const ch = px(attr(kid(xfrm, 'chExt'), 'cy'));
          const inner: Frame = {
            x: outer.x,
            y: outer.y,
            sx: cw ? outer.w / cw : 1,
            sy: ch ? outer.h / ch : 1,
            cx: px(attr(chOff, 'x')),
            cy: px(attr(chOff, 'y')),
          };
          items.push(...readTree(el, ctx, inner, placeholders));
        }
        break;
      }
      case 'graphicFrame': {
        const box = boxOf(kid(el, 'xfrm'), frame);
        const data = path(el, 'graphic', 'graphicData');
        const uri = text(data, 'uri');
        const table = kid(data, 'tbl');
        if (box) items.push(table ? readTable(table, box, ctx) : { kind: 'other', box, label: otherLabel(uri) });
        break;
      }
    }
  }
  return items;
}

const otherLabel = (uri: string): 'chart' | 'diagram' | 'object' =>
  uri.includes('chart') ? 'chart' : uri.includes('diagram') ? 'diagram' : 'object';

/** Placeholder types that share their layout's and master's placeholder (and text style) with another type. */
const PLACEHOLDER_KINDS: Record<string, string> = { ctrTitle: 'title', subTitle: 'body', obj: 'body' };
const kindOf = (ph: Element | null): string => {
  const type = text(ph, 'type', 'body');
  return PLACEHOLDER_KINDS[type] ?? type;
};

/** The layout's and the master's shapes for a placeholder: by its index, else by its type. */
function placeholderSources(ph: Element | null, ctx: Context): Element[] {
  if (!ph) return [];
  const idx = attr(ph, 'idx');
  const kind = kindOf(ph);
  const find = (part: Element | null): Element | null => {
    const shapes = children(path(part, 'cSld', 'spTree')).filter((s) => placeholderOf(s) !== null);
    const byIndex = idx === null ? undefined : shapes.find((s) => attr(placeholderOf(s), 'idx') === idx);
    return byIndex ?? shapes.find((s) => kindOf(placeholderOf(s)) === kind) ?? null;
  };
  return [find(ctx.layout), find(ctx.master)].filter((s) => s !== null);
}

const inheritedBox = (sources: readonly Element[], frame: Frame | null): Box | null =>
  firstOf(sources, (s) => boxOf(path(s, 'spPr', 'xfrm'), frame));

const GEOMETRIES: Record<string, Geometry> = {
  ellipse: 'ellipse',
  circle: 'ellipse',
  roundRect: 'roundRect',
  snipRoundRect: 'roundRect',
  round2SameRect: 'roundRect',
};

/** A style reference's colour (fillRef, lnRef), when its index asks for one. */
const referenced = (style: Element | null, name: string, ctx: Context): string | null => {
  const ref = kid(style, name);
  return num(ref, 'idx') > 0 ? colorOf(ref, ctx) : null;
};

function readLine(props: Element | null, style: Element | null, ctx: Context): Line | null {
  const ln = kid(props, 'ln');
  if (kid(ln, 'noFill')) return null;
  const color = colorOf(kid(ln, 'solidFill'), ctx) ?? referenced(style, 'lnRef', ctx);
  return color ? { color, width: Math.max(1, px(attr(ln, 'w'))) } : null;
}

function readShape(el: Element, ph: Element | null, ctx: Context, frame: Frame | null): Item | null {
  const props = kid(el, 'spPr');
  const sources = placeholderSources(ph, ctx);
  const box = boxOf(kid(props, 'xfrm'), frame) ?? inheritedBox(sources, frame);
  if (!box) return null;
  const style = kid(el, 'style');
  const fill = firstOf([props, ...sources.map((s) => kid(s, 'spPr'))], (p) => readFill(p, ctx)) ?? {
    color: referenced(style, 'fillRef', ctx),
    image: null,
  };
  return {
    kind: 'shape',
    box,
    geometry: GEOMETRIES[text(kid(props, 'prstGeom'), 'prst')] ?? 'rect',
    fill: fill.color,
    image: fill.image,
    line: readLine(props, style, ctx),
    text: readText(kid(el, 'txBody'), ph, sources, ctx, colorOf(kid(style, 'fontRef'), ctx)),
  };
}

// ------------------------------------------------------------------------------------------------------- text

/** A paragraph's style as its levels and runs build it up; margins left null fall back to the bullet's. */
type Style = {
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

const ALIGN: Record<string, Paragraph['align']> = {
  l: 'left',
  ctr: 'center',
  r: 'right',
  just: 'justify',
  dist: 'justify',
};
const ANCHOR: Record<string, TextBody['anchor']> = { ctr: 'middle', b: 'bottom' };
/** A bullet that numbers its paragraphs. */
const NUMBERED = '#';

function fontOf(typeface: string | null, theme: Theme): string | null {
  if (typeface === null) return null;
  if (typeface.startsWith('+mj')) return theme.majorFont;
  if (typeface.startsWith('+mn')) return theme.minorFont;
  return typeface;
}

/** What a run's or a level's properties say, the unset ones left out. */
function runStyle(rPr: Element | null, ctx: Context): Partial<Style> {
  const style: Partial<Style> = {};
  const sz = attr(rPr, 'sz');
  if (sz) style.size = Number(sz) / 100;
  const b = attr(rPr, 'b');
  if (b !== null) style.bold = flag(b);
  const i = attr(rPr, 'i');
  if (i !== null) style.italic = flag(i);
  const u = attr(rPr, 'u');
  if (u !== null) style.underline = u !== 'none';
  const color = colorOf(kid(rPr, 'solidFill'), ctx);
  if (color) style.color = color;
  const font = fontOf(attr(kid(rPr, 'latin'), 'typeface'), ctx.theme);
  if (font) style.font = font;
  return style;
}

const points = (el: Element | null): number | null => {
  const value = attr(kid(el, 'spcPts'), 'val');
  return value === null ? null : (Number(value) / 100) * PX_PER_PT;
};

function levelStyle(pPr: Element | null, ctx: Context): Partial<Style> {
  const style = runStyle(kid(pPr, 'defRPr'), ctx);
  const align = ALIGN[text(pPr, 'algn')];
  if (align) style.align = align;
  if (kid(pPr, 'buNone')) style.bullet = null;
  const char = attr(kid(pPr, 'buChar'), 'char');
  if (char) style.bullet = char;
  if (kid(pPr, 'buAutoNum')) style.bullet = NUMBERED;
  const marL = attr(pPr, 'marL');
  if (marL !== null) style.marginLeft = px(marL);
  const indent = attr(pPr, 'indent');
  if (indent !== null) style.indent = px(indent);
  const before = points(kid(pPr, 'spcBef'));
  if (before !== null) style.spaceBefore = before;
  const after = points(kid(pPr, 'spcAft'));
  if (after !== null) style.spaceAfter = after;
  const line = attr(path(pPr, 'lnSpc', 'spcPct'), 'val');
  if (line) style.lineHeight = (Number(line) / 100000) * 1.2;
  return style;
}

/** The master's text style a shape starts from: titles, body text, or anything else. */
function masterStyle(ph: Element | null, ctx: Context): Element | null {
  const kind = ph ? kindOf(ph) : 'other';
  const name = kind === 'title' ? 'titleStyle' : kind === 'body' ? 'bodyStyle' : 'otherStyle';
  return path(ctx.master, 'txStyles', name);
}

/** The text color when nothing sets one: the theme's tx1, else black. */
function defaultColor(ctx: Context): string {
  const hex = schemeColor('tx1', ctx);
  return hex ? withModifiers(hex, []) : '#000000';
}

const textOf = (run: Element): string =>
  kids(run, 't')
    .map((t) => t.textContent)
    .join('');

function readText(
  body: Element | null,
  ph: Element | null,
  sources: readonly Element[],
  ctx: Context,
  fontColor: string | null,
): TextBody | null {
  if (!body) return null;
  const general = [...sources].reverse();
  // From the most general to the most specific: the master's text styles, the master's and layout's placeholder, the shape.
  const lists = [masterStyle(ph, ctx), ...general.map((s) => path(s, 'txBody', 'lstStyle')), kid(body, 'lstStyle')];
  const bodies = [...general.map((s) => path(s, 'txBody', 'bodyPr')), kid(body, 'bodyPr')];
  const fromBodies = (name: string): string | null =>
    bodies.reduce<string | null>((value, b) => attr(b, name) ?? value, null);
  const autofit = path(body, 'bodyPr', 'normAutofit');
  const fontScale = num(autofit, 'fontScale', 100000) / 100000;
  const lineReduction = num(autofit, 'lnSpcReduction') / 100000;
  const inset = (name: string, fallback: number) => px(fromBodies(name), fallback / EMU_PER_PX);
  const base: Style = {
    size: 18,
    bold: false,
    italic: false,
    underline: false,
    color: fontColor ?? defaultColor(ctx),
    font: ph && kindOf(ph) === 'title' ? ctx.theme.majorFont : ctx.theme.minorFont,
    align: 'left',
    bullet: null,
    spaceBefore: 0,
    spaceAfter: 0,
    marginLeft: null,
    indent: null,
    lineHeight: 1.2,
  };
  const toRun = (style: Style, text: string): Run => ({
    text,
    size: style.size * fontScale,
    bold: style.bold,
    italic: style.italic,
    underline: style.underline,
    color: style.color,
    font: style.font,
  });
  const counters = new Map<number, number>();

  const paragraphs = kids(body, 'p').map((p): Paragraph => {
    const pPr = kid(p, 'pPr');
    const level = num(pPr, 'lvl');
    const style: Style = { ...base };
    for (const list of lists) Object.assign(style, levelStyle(kid(list, `lvl${level + 1}pPr`), ctx));
    Object.assign(style, levelStyle(pPr, ctx));
    const runs: Run[] = [];
    for (const child of p.children) {
      if (child.localName === 'br') runs.push(toRun(style, '\n'));
      else if (child.localName === 'r' || child.localName === 'fld') {
        const words = textOf(child);
        if (words) runs.push(toRun({ ...style, ...runStyle(kid(child, 'rPr'), ctx) }, words));
      }
    }
    let bullet = runs.length > 0 ? style.bullet : null;
    if (bullet === NUMBERED) {
      const n = (counters.get(level) ?? 0) + 1;
      counters.set(level, n);
      bullet = `${n}.`;
    } else counters.delete(level);
    return {
      align: style.align,
      level,
      bullet,
      spaceBefore: style.spaceBefore,
      spaceAfter: style.spaceAfter,
      marginLeft: style.marginLeft ?? (bullet ? 24 : 0) + level * 36,
      indent: style.indent ?? (bullet ? -24 : 0),
      lineHeight: Math.max(0.8, style.lineHeight * (1 - lineReduction)),
      size: (runStyle(kid(p, 'endParaRPr'), ctx).size ?? style.size) * fontScale,
      runs,
    };
  });
  if (!paragraphs.some((p) => p.runs.some((r) => r.text !== '\n'))) return null;
  return {
    anchor: ANCHOR[fromBodies('anchor') ?? ''] ?? 'top',
    inset: [inset('lIns', 91440), inset('tIns', 45720), inset('rIns', 91440), inset('bIns', 45720)],
    paragraphs,
  };
}

const EMPTY_CELL: TextBody = { anchor: 'top', inset: [9.6, 4.8, 9.6, 4.8], paragraphs: [] };

function readTable(table: Element, box: Box, ctx: Context): Item {
  const columns = kids(kid(table, 'tblGrid'), 'gridCol').map((c) => px(attr(c, 'w')));
  const rows = kids(table, 'tr').map(
    (tr): TableRow => ({
      height: px(attr(tr, 'h')),
      cells: kids(tr, 'tc')
        .filter((tc) => attr(tc, 'hMerge') !== '1' && attr(tc, 'vMerge') !== '1')
        .map((tc) => ({
          span: num(tc, 'gridSpan', 1),
          fill: colorOf(path(tc, 'tcPr', 'solidFill'), ctx),
          text: readText(kid(tc, 'txBody'), null, [], ctx, null) ?? EMPTY_CELL,
        })),
    }),
  );
  return { kind: 'table', box, columns, rows };
}
