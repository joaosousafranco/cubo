import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type {
  Box,
  Deck,
  Geometry,
  Item,
  Line,
  Slide,
  TableRow,
  TextBody,
} from '../../domain/models/Deck.types';
import { DeckFailure } from '../../domain/models/DeckFailure';
import type { Zip } from '../zip/Zip';
import type { Context, Fill, Frame, Picture } from './models/PptxParts.types';
import type { OfficeXml } from './OfficeXml';
import type { PptxColors } from './PptxColors';
import { PptxPackage } from './PptxPackage';
import type { PptxPlaceholders } from './PptxPlaceholders';
import type { PptxText } from './PptxText';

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

const PRESENTATION = 'ppt/presentation.xml';

const GEOMETRIES: Record<string, Geometry> = {
  ellipse: 'ellipse',
  circle: 'ellipse',
  roundRect: 'roundRect',
  snipRoundRect: 'roundRect',
  round2SameRect: 'roundRect',
};

const EMPTY_CELL: TextBody = { anchor: 'top', inset: [9.6, 4.8, 9.6, 4.8], paragraphs: [] };

/**
 * Reads a PowerPoint deck for a preview: each slide as boxes in pixels (text with its runs, pictures, simple shapes,
 * tables) over its background. Placeholders take their place, size and text style from the slide's layout and master,
 * colours from the theme, as PowerPoint does.
 */
export class Pptx {
  constructor(
    private readonly zip: Zip,
    private readonly xml: OfficeXml,
    private readonly colors: PptxColors,
    private readonly placeholders: PptxPlaceholders,
    private readonly text: PptxText,
  ) {}

  /** Fetches the deck at a URL and reads it; a failure when it cannot be fetched or read. */
  async load(url: string): Promise<Result<Deck, DeckFailure>> {
    try {
      const response = await fetch(url);
      if (!response.ok) return Fail(new DeckFailure('unreachable'));
      return await this.read(await response.arrayBuffer());
    } catch {
      return Fail(new DeckFailure('unreachable'));
    }
  }

  /** Lets go of the pictures a deck read, once it is no longer shown. */
  release(deck: Deck): void {
    for (const url of deck.urls) URL.revokeObjectURL(url);
  }

  private imageTypeOf(name: string): string | null {
    return IMAGE_TYPES[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? null;
  }

  private isXml(name: string) {
    return name.endsWith('.xml') || name.endsWith('.rels');
  }

  private showsMaster(el: Element | null) {
    return this.xml.attr(el, 'showMasterSp') !== '0';
  }

  private readSlide(pkg: PptxPackage, slideName: string): Slide {
    const slide = pkg.part(slideName);
    const layoutName = pkg.related(slideName, 'slideLayout');
    const layout = pkg.part(layoutName);
    const masterName = pkg.related(layoutName, 'slideMaster');
    const master = pkg.part(masterName);
    const colorMap = new Map<string, string>();
    const override =
      this.xml.path(slide, 'clrMapOvr', 'overrideClrMapping') ??
      this.xml.path(layout, 'clrMapOvr', 'overrideClrMapping');
    for (const a of [
      ...this.xml.attributesOf(this.xml.kid(master, 'clrMap')),
      ...this.xml.attributesOf(override),
    ]) {
      colorMap.set(a.localName, a.value);
    }
    const base = { pkg, theme: this.colors.theme(pkg, masterName), colorMap, layout, master };
    const at = (partName: string | null): Context => ({ ...base, partName });

    const background: Fill = this.xml.firstOf(
      [
        [slide, slideName],
        [layout, layoutName],
        [master, masterName],
      ] as const,
      ([part, partName]) => this.readBackground(part, at(partName)),
    ) ?? { color: null, image: null };

    const items: Item[] = [];
    // What the master and the layout draw themselves (logos, bands), under the slide's own shapes; never their placeholders.
    if (this.showsMaster(layout) && this.showsMaster(slide)) {
      items.push(
        ...this.readTree(this.xml.path(master, 'cSld', 'spTree'), at(masterName), null, false),
      );
    }
    if (this.showsMaster(slide))
      items.push(
        ...this.readTree(this.xml.path(layout, 'cSld', 'spTree'), at(layoutName), null, false),
      );
    items.push(...this.readTree(this.xml.path(slide, 'cSld', 'spTree'), at(slideName), null, true));
    return {
      background: background.color ?? '#ffffff',
      backgroundImage: background.image,
      items,
    };
  }

  private readBackground(part: Element | null, ctx: Context): Fill | null {
    const bg = this.xml.path(part, 'cSld', 'bg');
    const props = this.xml.kid(bg, 'bgPr');
    const fill = props
      ? this.readFill(props, ctx)
      : { color: this.colors.colorOf(this.xml.kid(bg, 'bgRef'), ctx), image: null };
    return fill && (fill.color || fill.image) ? fill : null;
  }

  /** The fill the properties set, or null when they set none. */
  private readFill(props: Element | null, ctx: Context): Fill | null {
    if (this.xml.kid(props, 'noFill')) return { color: null, image: null };
    const solid =
      this.xml.kid(props, 'solidFill') ?? this.xml.path(props, 'gradFill', 'gsLst', 'gs');
    if (solid) return { color: this.colors.colorOf(solid, ctx), image: null };
    const blip = this.xml.path(props, 'blipFill', 'blip');
    return blip ? { color: null, image: this.pictureOf(blip, ctx) } : null;
  }

  private pictureOf(blip: Element | null, ctx: Context): string | null {
    const relation = ctx.pkg.relations(ctx.partName).get(this.xml.text(blip, 'embed'));
    return relation ? ctx.pkg.picture(relation.target) : null;
  }

  private boxOf(xfrm: Element | null, frame: Frame | null): Box | null {
    if (!xfrm) return null;
    const off = this.xml.kid(xfrm, 'off');
    const ext = this.xml.kid(xfrm, 'ext');
    let x = this.xml.px(this.xml.attr(off, 'x'));
    let y = this.xml.px(this.xml.attr(off, 'y'));
    let w = this.xml.px(this.xml.attr(ext, 'cx'));
    let h = this.xml.px(this.xml.attr(ext, 'cy'));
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
      rotation: this.xml.num(xfrm, 'rot') / 60000,
      flipH: this.xml.attr(xfrm, 'flipH') === '1',
      flipV: this.xml.attr(xfrm, 'flipV') === '1',
    };
  }

  private readTree(
    tree: Element | null,
    ctx: Context,
    frame: Frame | null,
    placeholders: boolean,
  ): Item[] {
    const items: Item[] = [];
    for (const el of this.xml.children(tree)) {
      const ph = this.placeholders.of(el);
      if (ph && !placeholders) continue;
      switch (el.localName) {
        case 'sp': {
          const shape = this.readShape(el, ph, ctx, frame);
          if (shape) items.push(shape);
          break;
        }
        case 'pic': {
          const box =
            this.boxOf(this.xml.path(el, 'spPr', 'xfrm'), frame) ??
            this.inheritedBox(this.placeholders.sources(ph, ctx), frame);
          const src = this.pictureOf(this.xml.path(el, 'blipFill', 'blip'), ctx);
          if (box && src) items.push({ kind: 'image', box, src });
          break;
        }
        case 'cxnSp': {
          const box = this.boxOf(this.xml.path(el, 'spPr', 'xfrm'), frame);
          const line = this.readLine(this.xml.kid(el, 'spPr'), this.xml.kid(el, 'style'), ctx) ?? {
            color: '#000000',
            width: 1,
          };
          if (box) items.push({ kind: 'line', box, line });
          break;
        }
        case 'grpSp': {
          const xfrm = this.xml.path(el, 'grpSpPr', 'xfrm');
          const outer = this.boxOf(xfrm, frame);
          if (outer) {
            const chOff = this.xml.kid(xfrm, 'chOff');
            const cw = this.xml.px(this.xml.attr(this.xml.kid(xfrm, 'chExt'), 'cx'));
            const ch = this.xml.px(this.xml.attr(this.xml.kid(xfrm, 'chExt'), 'cy'));
            const inner: Frame = {
              x: outer.x,
              y: outer.y,
              sx: cw ? outer.w / cw : 1,
              sy: ch ? outer.h / ch : 1,
              cx: this.xml.px(this.xml.attr(chOff, 'x')),
              cy: this.xml.px(this.xml.attr(chOff, 'y')),
            };
            items.push(...this.readTree(el, ctx, inner, placeholders));
          }
          break;
        }
        case 'graphicFrame': {
          const box = this.boxOf(this.xml.kid(el, 'xfrm'), frame);
          const data = this.xml.path(el, 'graphic', 'graphicData');
          const uri = this.xml.text(data, 'uri');
          const table = this.xml.kid(data, 'tbl');
          if (box)
            items.push(
              table
                ? this.readTable(table, box, ctx)
                : { kind: 'other', box, label: this.otherLabel(uri) },
            );
          break;
        }
      }
    }
    return items;
  }

  private otherLabel(uri: string): 'chart' | 'diagram' | 'object' {
    return uri.includes('chart') ? 'chart' : uri.includes('diagram') ? 'diagram' : 'object';
  }

  private inheritedBox(sources: readonly Element[], frame: Frame | null): Box | null {
    return this.xml.firstOf(sources, (s) => this.boxOf(this.xml.path(s, 'spPr', 'xfrm'), frame));
  }

  /** A style reference's colour (fillRef, lnRef), when its index asks for one. */
  private referenced(style: Element | null, name: string, ctx: Context): string | null {
    const ref = this.xml.kid(style, name);
    return this.xml.num(ref, 'idx') > 0 ? this.colors.colorOf(ref, ctx) : null;
  }

  private readLine(props: Element | null, style: Element | null, ctx: Context): Line | null {
    const ln = this.xml.kid(props, 'ln');
    if (this.xml.kid(ln, 'noFill')) return null;
    const color =
      this.colors.colorOf(this.xml.kid(ln, 'solidFill'), ctx) ??
      this.referenced(style, 'lnRef', ctx);
    return color ? { color, width: Math.max(1, this.xml.px(this.xml.attr(ln, 'w'))) } : null;
  }

  private readShape(
    el: Element,
    ph: Element | null,
    ctx: Context,
    frame: Frame | null,
  ): Item | null {
    const props = this.xml.kid(el, 'spPr');
    const sources = this.placeholders.sources(ph, ctx);
    const box = this.boxOf(this.xml.kid(props, 'xfrm'), frame) ?? this.inheritedBox(sources, frame);
    if (!box) return null;
    const style = this.xml.kid(el, 'style');
    const fill = this.xml.firstOf([props, ...sources.map((s) => this.xml.kid(s, 'spPr'))], (p) =>
      this.readFill(p, ctx),
    ) ?? {
      color: this.referenced(style, 'fillRef', ctx),
      image: null,
    };
    return {
      kind: 'shape',
      box,
      geometry: GEOMETRIES[this.xml.text(this.xml.kid(props, 'prstGeom'), 'prst')] ?? 'rect',
      fill: fill.color,
      image: fill.image,
      line: this.readLine(props, style, ctx),
      text: this.text.read(
        this.xml.kid(el, 'txBody'),
        ph,
        sources,
        ctx,
        this.colors.colorOf(this.xml.kid(style, 'fontRef'), ctx),
      ),
    };
  }

  private readTable(table: Element, box: Box, ctx: Context): Item {
    const columns = this.xml
      .kids(this.xml.kid(table, 'tblGrid'), 'gridCol')
      .map((c) => this.xml.px(this.xml.attr(c, 'w')));
    const rows = this.xml.kids(table, 'tr').map(
      (tr): TableRow => ({
        height: this.xml.px(this.xml.attr(tr, 'h')),
        cells: this.xml
          .kids(tr, 'tc')
          .filter(
            (tc) => this.xml.attr(tc, 'hMerge') !== '1' && this.xml.attr(tc, 'vMerge') !== '1',
          )
          .map((tc) => ({
            span: this.xml.num(tc, 'gridSpan', 1),
            fill: this.colors.colorOf(this.xml.path(tc, 'tcPr', 'solidFill'), ctx),
            text: this.text.read(this.xml.kid(tc, 'txBody'), null, [], ctx, null) ?? EMPTY_CELL,
          })),
      }),
    );
    return { kind: 'table', box, columns, rows };
  }

  /** Reads a .pptx file's slides; a failure when the file is not a zip, is damaged, or holds no presentation. */
  async read(data: ArrayBuffer): Promise<Result<Deck, DeckFailure>> {
    const [zip, zipFailure] = this.zip.open(data);
    if (zipFailure)
      return Fail(new DeckFailure(zipFailure.reason === 'not-a-zip' ? 'not-a-zip' : 'damaged'));
    const texts = new Map<string, string>();
    const pictures = new Map<string, Picture>();
    const decoder = new TextDecoder();
    for (const name of zip.names) {
      const type = this.imageTypeOf(name);
      if (!type && !this.isXml(name)) continue;
      const [bytes, failure] = await zip.read(name);
      if (failure) return Fail(new DeckFailure('damaged'));
      if (type) pictures.set(name, { bytes, type });
      else texts.set(name, decoder.decode(bytes));
    }

    const pkg = new PptxPackage(this.xml, texts, pictures);
    const presentation = pkg.part(PRESENTATION);
    if (!presentation) return Fail(new DeckFailure('not-a-presentation'));
    const size = this.xml.kid(presentation, 'sldSz');
    const relations = pkg.relations(PRESENTATION);
    const slides: Slide[] = [];
    for (const id of this.xml.kids(this.xml.kid(presentation, 'sldIdLst'), 'sldId')) {
      const relation = relations.get(this.xml.relationId(id));
      if (relation) slides.push(this.readSlide(pkg, relation.target));
    }
    return Ok({
      width: this.xml.px(this.xml.attr(size, 'cx'), 960),
      height: this.xml.px(this.xml.attr(size, 'cy'), 540),
      slides,
      urls: pkg.urls,
    });
  }
}
