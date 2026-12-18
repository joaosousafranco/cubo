import type { Context, Palette, Rgb, Theme } from './models/PptxParts.types';
import type { OfficeXml } from './OfficeXml';
import type { PptxPackage } from './PptxPackage';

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

/** Reads a deck's colours: hex, scheme, system and preset ones, with their tints and shades, and its theme. */
export class PptxColors {
  constructor(private readonly xml: OfficeXml) {}

  schemeColor(name: string, { theme, colorMap }: Palette): string | null {
    return theme.colors.get(colorMap.get(name) ?? name) ?? null;
  }

  /** The hex of a colour element, before its tints; null when it names no colour this reader knows. */
  private hexOf(color: Element | undefined, palette: Palette): string | null {
    if (!color) return null;
    switch (color.localName) {
      case 'srgbClr':
        return this.xml.attr(color, 'val');
      case 'schemeClr':
        return this.schemeColor(this.xml.text(color, 'val'), palette);
      case 'sysClr':
        return (
          this.xml.attr(color, 'lastClr') ??
          (this.xml.attr(color, 'val') === 'window' ? 'FFFFFF' : '000000')
        );
      case 'prstClr':
        return PRESET_COLORS[this.xml.text(color, 'val')] ?? null;
      case 'scrgbClr':
        return ['r', 'g', 'b']
          .map((c) =>
            Math.round((this.xml.num(color, c) / 100000) * 255)
              .toString(16)
              .padStart(2, '0'),
          )
          .join('');
      default:
        return null;
    }
  }

  /** The CSS colour of a fill-like element (solidFill, a style reference, a gradient stop): its colour, with its tints. */
  colorOf(el: Element | null, palette: Palette): string | null {
    const color = this.xml.children(el)[0];
    const hex = this.hexOf(color, palette);
    return hex === null ? null : this.withModifiers(hex, this.xml.children(color));
  }

  withModifiers(hex: string, modifiers: readonly Element[]): string {
    const channel = (at: number) => Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    let rgb: Rgb = [channel(0), channel(2), channel(4)];
    let alpha = 1;
    for (const m of modifiers) {
      const v = this.xml.num(m, 'val') / 100000;
      switch (m.localName) {
        case 'lumMod':
        case 'lumOff': {
          const [h, s, l] = this.toHsl(rgb);
          rgb = this.fromHsl(h, s, m.localName === 'lumMod' ? l * v : Math.min(1, l + v));
          break;
        }
        case 'tint':
          rgb = this.each(rgb, (c) => c + (1 - c) * (1 - v));
          break;
        case 'shade':
          rgb = this.each(rgb, (c) => c * v);
          break;
        case 'alpha':
          alpha = v;
          break;
      }
    }
    const [r, g, b] = this.each(rgb, (c) => Math.round(Math.max(0, Math.min(1, c)) * 255));
    if (alpha < 1) return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
    return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
  }

  private toHsl([r, g, b]: Rgb): Rgb {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h =
      max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
  }

  private fromHsl(h: number, s: number, l: number): Rgb {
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

  private each([r, g, b]: Rgb, f: (c: number) => number): Rgb {
    return [f(r), f(g), f(b)];
  }

  theme(pkg: PptxPackage, masterName: string | null): Theme {
    const elements = this.xml.path(pkg.part(pkg.related(masterName, 'theme')), 'themeElements');
    const colors = new Map<string, string>();
    for (const c of this.xml.children(this.xml.path(elements, 'clrScheme'))) {
      const value =
        this.xml.attr(this.xml.kid(c, 'srgbClr'), 'val') ??
        this.xml.attr(this.xml.kid(c, 'sysClr'), 'lastClr');
      if (value) colors.set(c.localName, value);
    }
    const fonts = this.xml.path(elements, 'fontScheme');
    return {
      colors,
      majorFont: this.xml.attr(this.xml.path(fonts, 'majorFont', 'latin'), 'typeface'),
      minorFont: this.xml.attr(this.xml.path(fonts, 'minorFont', 'latin'), 'typeface'),
    };
  }

  /** The text color when nothing sets one: the theme's tx1, else black. */
  defaultColor(ctx: Context): string {
    const hex = this.schemeColor('tx1', ctx);
    return hex ? this.withModifiers(hex, []) : '#000000';
  }
}
