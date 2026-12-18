/** English Metric Units in a pixel, the unit an Office document measures its parts in. */
export const EMU_PER_PX = 9525;
const PX_PER_PT = 96 / 72;

/** Reads the XML an Office document is made of, by local names, whatever their prefixes. */
export class OfficeXml {
  px(emu: string | null, fallback = 0): number {
    return emu ? Number(emu) / EMU_PER_PX : fallback;
  }

  children(el: Element | null | undefined): Element[] {
    return el ? [...el.children] : [];
  }

  attributesOf(el: Element | null): Attr[] {
    return el ? [...el.attributes] : [];
  }

  kids(el: Element | null, name: string): Element[] {
    return this.children(el).filter((c) => c.localName === name);
  }

  kid(el: Element | null, name: string): Element | null {
    return this.children(el).find((c) => c.localName === name) ?? null;
  }

  path(el: Element | null, ...names: string[]): Element | null {
    return names.reduce<Element | null>((at, name) => this.kid(at, name), el);
  }

  /** An attribute by its local name (r:embed is "embed"), whatever its prefix. */
  attr(el: Element | null, name: string): string | null {
    for (const a of this.attributesOf(el)) if (a.localName === name) return a.value;
    return null;
  }

  text(el: Element | null, name: string, fallback = ''): string {
    return this.attr(el, name) ?? fallback;
  }

  num(el: Element | null, name: string, fallback = 0): number {
    return Number(this.attr(el, name) ?? fallback);
  }

  flag(value: string | null): boolean {
    return value === '1' || value === 'true';
  }

  /** The relationship id an element points with (r:id), not its own id attribute; empty when it has none. */
  relationId(el: Element): string {
    for (const a of el.attributes) {
      if (a.localName === 'id' && (a.namespaceURI ?? '').includes('relationships')) return a.value;
    }
    return '';
  }

  /** A part's root element, or null when it is not well-formed XML. */
  parse(source: string): Element | null {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    return doc.getElementsByTagName('parsererror').length > 0 ? null : doc.documentElement;
  }

  /** The first item that gives something, or null. */
  firstOf<T, R>(items: readonly T[], read: (item: T) => R | null): R | null {
    for (const item of items) {
      const found = read(item);
      if (found !== null) return found;
    }
    return null;
  }

  points(el: Element | null): number | null {
    const value = this.attr(this.kid(el, 'spcPts'), 'val');
    return value === null ? null : (Number(value) / 100) * PX_PER_PT;
  }
}
