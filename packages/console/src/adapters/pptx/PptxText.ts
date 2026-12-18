import type { Paragraph, Run, TextBody } from '../../domain/models/Deck.types';
import type { Context, Style, Theme } from './models/PptxParts.types';
import { EMU_PER_PX, type OfficeXml } from './OfficeXml';
import type { PptxColors } from './PptxColors';
import type { PptxPlaceholders } from './PptxPlaceholders';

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

/** Reads the text of a shape or a table cell, styled as the master, the layout and the shape say. */
export class PptxText {
  constructor(
    private readonly xml: OfficeXml,
    private readonly colors: PptxColors,
    private readonly placeholders: PptxPlaceholders,
  ) {}

  private fontOf(typeface: string | null, theme: Theme): string | null {
    if (typeface === null) return null;
    if (typeface.startsWith('+mj')) return theme.majorFont;
    if (typeface.startsWith('+mn')) return theme.minorFont;
    return typeface;
  }

  /** What a run's or a level's properties say, the unset ones left out. */
  private runStyle(rPr: Element | null, ctx: Context): Partial<Style> {
    const style: Partial<Style> = {};
    const sz = this.xml.attr(rPr, 'sz');
    if (sz) style.size = Number(sz) / 100;
    const b = this.xml.attr(rPr, 'b');
    if (b !== null) style.bold = this.xml.flag(b);
    const i = this.xml.attr(rPr, 'i');
    if (i !== null) style.italic = this.xml.flag(i);
    const u = this.xml.attr(rPr, 'u');
    if (u !== null) style.underline = u !== 'none';
    const color = this.colors.colorOf(this.xml.kid(rPr, 'solidFill'), ctx);
    if (color) style.color = color;
    const font = this.fontOf(this.xml.attr(this.xml.kid(rPr, 'latin'), 'typeface'), ctx.theme);
    if (font) style.font = font;
    return style;
  }

  private levelStyle(pPr: Element | null, ctx: Context): Partial<Style> {
    const style = this.runStyle(this.xml.kid(pPr, 'defRPr'), ctx);
    const align = ALIGN[this.xml.text(pPr, 'algn')];
    if (align) style.align = align;
    if (this.xml.kid(pPr, 'buNone')) style.bullet = null;
    const char = this.xml.attr(this.xml.kid(pPr, 'buChar'), 'char');
    if (char) style.bullet = char;
    if (this.xml.kid(pPr, 'buAutoNum')) style.bullet = NUMBERED;
    const marL = this.xml.attr(pPr, 'marL');
    if (marL !== null) style.marginLeft = this.xml.px(marL);
    const indent = this.xml.attr(pPr, 'indent');
    if (indent !== null) style.indent = this.xml.px(indent);
    const before = this.xml.points(this.xml.kid(pPr, 'spcBef'));
    if (before !== null) style.spaceBefore = before;
    const after = this.xml.points(this.xml.kid(pPr, 'spcAft'));
    if (after !== null) style.spaceAfter = after;
    const line = this.xml.attr(this.xml.path(pPr, 'lnSpc', 'spcPct'), 'val');
    if (line) style.lineHeight = (Number(line) / 100000) * 1.2;
    return style;
  }

  /** The master's text style a shape starts from: titles, body text, or anything else. */
  private masterStyle(ph: Element | null, ctx: Context): Element | null {
    const kind = ph ? this.placeholders.kindOf(ph) : 'other';
    const name = kind === 'title' ? 'titleStyle' : kind === 'body' ? 'bodyStyle' : 'otherStyle';
    return this.xml.path(ctx.master, 'txStyles', name);
  }

  private textOf(run: Element): string {
    return this.xml
      .kids(run, 't')
      .map((t) => t.textContent)
      .join('');
  }

  read(
    body: Element | null,
    ph: Element | null,
    sources: readonly Element[],
    ctx: Context,
    fontColor: string | null,
  ): TextBody | null {
    if (!body) return null;
    const general = [...sources].reverse();
    // From the most general to the most specific: the master's text styles, the master's and layout's placeholder, the shape.
    const lists = [
      this.masterStyle(ph, ctx),
      ...general.map((s) => this.xml.path(s, 'txBody', 'lstStyle')),
      this.xml.kid(body, 'lstStyle'),
    ];
    const bodies = [
      ...general.map((s) => this.xml.path(s, 'txBody', 'bodyPr')),
      this.xml.kid(body, 'bodyPr'),
    ];
    const fromBodies = (name: string): string | null =>
      bodies.reduce<string | null>((value, b) => this.xml.attr(b, name) ?? value, null);
    const autofit = this.xml.path(body, 'bodyPr', 'normAutofit');
    const fontScale = this.xml.num(autofit, 'fontScale', 100000) / 100000;
    const lineReduction = this.xml.num(autofit, 'lnSpcReduction') / 100000;
    const inset = (name: string, fallback: number) =>
      this.xml.px(fromBodies(name), fallback / EMU_PER_PX);
    const base: Style = {
      size: 18,
      bold: false,
      italic: false,
      underline: false,
      color: fontColor ?? this.colors.defaultColor(ctx),
      font:
        ph && this.placeholders.kindOf(ph) === 'title' ? ctx.theme.majorFont : ctx.theme.minorFont,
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

    const paragraphs = this.xml.kids(body, 'p').map((p): Paragraph => {
      const pPr = this.xml.kid(p, 'pPr');
      const level = this.xml.num(pPr, 'lvl');
      const style: Style = { ...base };
      for (const list of lists)
        Object.assign(style, this.levelStyle(this.xml.kid(list, `lvl${level + 1}pPr`), ctx));
      Object.assign(style, this.levelStyle(pPr, ctx));
      const runs: Run[] = [];
      for (const child of p.children) {
        if (child.localName === 'br') runs.push(toRun(style, '\n'));
        else if (child.localName === 'r' || child.localName === 'fld') {
          const words = this.textOf(child);
          if (words)
            runs.push(
              toRun({ ...style, ...this.runStyle(this.xml.kid(child, 'rPr'), ctx) }, words),
            );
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
        size: (this.runStyle(this.xml.kid(p, 'endParaRPr'), ctx).size ?? style.size) * fontScale,
        runs,
      };
    });
    if (!paragraphs.some((p) => p.runs.some((r) => r.text !== '\n'))) return null;
    return {
      anchor: ANCHOR[fromBodies('anchor') ?? ''] ?? 'top',
      inset: [
        inset('lIns', 91440),
        inset('tIns', 45720),
        inset('rIns', 91440),
        inset('bIns', 45720),
      ],
      paragraphs,
    };
  }
}
