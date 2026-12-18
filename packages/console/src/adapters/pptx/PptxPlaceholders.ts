import type { Context } from './models/PptxParts.types';
import type { OfficeXml } from './OfficeXml';

/** Placeholder types that share their layout's and master's placeholder (and text style) with another type. */
const PLACEHOLDER_KINDS: Record<string, string> = {
  ctrTitle: 'title',
  subTitle: 'body',
  obj: 'body',
};

/** Finds what a placeholder takes from the slide's layout and master. */
export class PptxPlaceholders {
  constructor(private readonly xml: OfficeXml) {}

  /** The placeholder an item stands for, from its non-visual properties (always its first child). */
  of(el: Element): Element | null {
    return this.xml.path(el.firstElementChild, 'nvPr', 'ph');
  }

  kindOf(ph: Element | null): string {
    const type = this.xml.text(ph, 'type', 'body');
    return PLACEHOLDER_KINDS[type] ?? type;
  }

  /** The layout's and the master's shapes for a placeholder: by its index, else by its type. */
  sources(ph: Element | null, ctx: Context): Element[] {
    if (!ph) return [];
    const idx = this.xml.attr(ph, 'idx');
    const kind = this.kindOf(ph);
    const find = (part: Element | null): Element | null => {
      const shapes = this.xml
        .children(this.xml.path(part, 'cSld', 'spTree'))
        .filter((s) => this.of(s) !== null);
      const byIndex =
        idx === null ? undefined : shapes.find((s) => this.xml.attr(this.of(s), 'idx') === idx);
      return byIndex ?? shapes.find((s) => this.kindOf(this.of(s)) === kind) ?? null;
    };
    return [find(ctx.layout), find(ctx.master)].filter((s) => s !== null);
  }
}
