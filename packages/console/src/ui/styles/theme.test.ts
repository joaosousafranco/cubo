import officeScene from '../pages/floor/OfficeScene.tsx?raw';
import css from './global.css?raw';

/** The source of every UI module outside the tests, by path. */
const uiSources: Record<string, string> = import.meta.glob(
  ['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
);

/** The custom properties a theme block of global.css sets, by name. */
function themeTokens(selector: ':root' | '.dark'): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const block = css.slice(start, css.indexOf('\n}', start));
  return Object.fromEntries(
    [...block.matchAll(/\n {2}--([a-z0-9-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]),
  );
}

type Rgb = [number, number, number];
type Oklch = { l: number; c: number; h: number };

function srgbToLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/** The sRGB channels (0 to 1) of a #rrggbb colour, or undefined for any other value. */
function hexToRgb(value: string): Rgb | undefined {
  const hex = value.trim();
  if (!/^#[0-9a-f]{6}$/i.test(hex)) {
    return undefined;
  }
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function rgbToOklch([r, g, b]: Rgb): Oklch {
  const [lr, lg, lb] = [srgbToLinear(r), srgbToLinear(g), srgbToLinear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(a, bb),
    h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360,
  };
}

/** The OKLCH form of a hex or oklch() value, or undefined when the value is not a colour (var(), url()). */
function toOklch(value: string): Oklch | undefined {
  const oklch = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*[\d.]+\s*)?\)$/.exec(
    value.trim(),
  );
  if (oklch) {
    return { l: Number(oklch[1]), c: Number(oklch[2]), h: Number(oklch[3]) };
  }
  const rgb = hexToRgb(value);
  return rgb ? rgbToOklch(rgb) : undefined;
}

/** WCAG relative luminance of a #rrggbb colour; NaN when it is not one, so a contrast check fails. */
function luminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) {
    return Number.NaN;
  }
  const [r, g, b] = rgb;
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/** A #rrggbb colour laid at `alpha` over another, as the browser composes a Tailwind `/NN` opacity. */
function over(top: string, alpha: number, bottom: string): string {
  const [a, b] = [hexToRgb(top), hexToRgb(bottom)];
  if (!a || !b) {
    return '';
  }
  const channels = a.map((channel, i) =>
    Math.round((channel * alpha + (b[i] ?? 0) * (1 - alpha)) * 255),
  );
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

function contrast(foreground: string, background: string): number {
  const [a, b] = [luminance(foreground), luminance(background)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const KEPT_SCENE = /^scene-(sky-|skyline$|leaf|glass$|city-light$)/;
const STATUS =
  /^(sign-|destructive$|destructive-foreground$|success$|success-foreground$|warning$|warning-foreground$)/;

/**
 * Plain white in any spelling a status fill could be written with: a class, a style value, an SVG attribute or an
 * rgb() colour, with or without alpha (`#ffff`, `#ffffff80`). `background-color` and `backgroundColor` are not text,
 * so `color` must not follow a word or a dash.
 */
const PLAIN_WHITE =
  /(?<![-\w])(?:color|fg|fill|stroke)\s*[:=]\s*["'{]*(?:white|#f{3,4}|#f{6}(?:[0-9a-f]{2})?)\b|\b(?:text|fill|stroke)-(?:white(?![\w-])|\[(?:white|#f{3,4}|#f{6}(?:[0-9a-f]{2})?)\])|\brgba?\(\s*255[\s,]+255[\s,]+255\b/i;

/** Tailwind's warning tint, with a numeric or an arbitrary opacity: `bg-warning/15`, `bg-warning/[0.15]`. */
const WARNING_TINT = /\bbg-warning\/(?:\d+|\[[^\]]+\])/;
/** Amber text, but not `text-warning-foreground`. */
const AMBER_TEXT = /\btext-warning\b(?!-)/;

/**
 * The index just past the bracket that closes the one at `open`, or `limit` if it is not closed before it. Quoted
 * strings, `\x` escapes and `//` and `/* *\/` comments are skipped; a template's `${}` is not parsed, so `limit` is
 * what keeps a quote read wrongly from running into the next class list.
 */
function closeOf(source: string, open: number, limit: number): number {
  const pairs: Record<string, string> = { '(': ')', '{': '}' };
  const stack: string[] = [];
  let quote = '';
  for (let at = open; at < limit; at += 1) {
    const char = source[at] ?? '';
    const pair = source.slice(at, at + 2);
    if (char === '\\') {
      at += 1;
    } else if (quote) {
      quote = char === quote ? '' : quote;
    } else if (pair === '//' || pair === '/*') {
      const close = pair === '//' ? '\n' : '*/';
      const end = source.indexOf(close, at + 2);
      at = end < 0 ? limit : end + close.length - 1;
    } else if (char === "'" || char === '"' || char === '`') {
      quote = char;
    } else if (pairs[char]) {
      stack.push(pairs[char]);
    } else if (char === stack.at(-1)) {
      stack.pop();
      if (stack.length === 0) return at + 1;
    }
  }
  return limit;
}

/** Where a class list starts: a `className=` value or a `cn(` or `cva(` call. */
const UNIT_START = /\bclassName=\s*([{'"])|\b(?:cn|cva)\(/g;

/**
 * Every class list in a source, each as a whole: a `className=` value or a `cn(...)` or `cva(...)` call from its start
 * to its matching close, so `cn('bg-warning/15', cond && 'text-warning')` is one unit, plus every single string
 * literal, so a class list kept in a constant is seen too. A unit never runs past the next start, so two separate class
 * lists in one file never join into one unit.
 */
function classUnits(source: string): string[] {
  const units: string[] = source.match(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g) ?? [];
  const starts = [...source.matchAll(UNIT_START)];
  starts.forEach((start, i) => {
    const opener = start[1];
    const open = (start.index ?? 0) + start[0].length - 1;
    const limit = starts[i + 1]?.index ?? source.length;
    const end =
      opener === "'" || opener === '"'
        ? source.indexOf(opener, open + 1) + 1
        : closeOf(source, open, limit);
    units.push(source.slice(open, end));
  });
  return units;
}

/** Whether a source writes amber text on a warning tint within one class list. */
function amberOnTint(source: string): boolean {
  return classUnits(source).some((unit) => WARNING_TINT.test(unit) && AMBER_TEXT.test(unit));
}

/** The foreground/background token pairs, with the ratio they must reach. */
const TEXT_PAIRS: [string, string, number][] = [
  ['foreground', 'background', 4.5],
  ['muted-foreground', 'background', 4.5],
  ['muted-foreground', 'card', 4.5],
  ['muted-foreground', 'muted', 4.5],
  ['muted-foreground', 'accent', 4.5],
  ['primary-foreground', 'primary', 4.5],
  ['accent-foreground', 'accent', 4.5],
  ['brand', 'background', 4.5],
  ['brand', 'card', 4.5],
  ['brand', 'muted', 4.5],
  ['secondary-foreground', 'secondary', 4.5],
  ['rail-foreground', 'rail', 4.5],
  ['screen-foreground', 'screen', 4.5],
  ['warning-foreground', 'warning', 4.5],
  ['destructive-foreground', 'destructive', 4.5],
  ['success-foreground', 'success', 4.5],
  ['ring', 'background', 3],
  ['ring', 'card', 3],
  ['input', 'background', 3],
  ['input', 'card', 3],
];

describe('the Indigo Ink theme in global.css', () => {
  it.each([':root', '.dark'] as const)(
    'has no warm hue left outside the scene keep list and status tokens in %s',
    (selector) => {
      // Arrange
      const tokens = Object.entries(themeTokens(selector)).filter(
        ([name]) => !KEPT_SCENE.test(name) && !STATUS.test(name),
      );

      // Act
      const warm = tokens.filter(([, value]) => {
        const colour = toOklch(value);
        return colour !== undefined && colour.c > 0.03 && colour.h >= 20 && colour.h <= 75;
      });

      // Assert
      expect(tokens.length).toBeGreaterThan(30);
      expect(warm).toEqual([]);
    },
  );

  it.each([':root', '.dark'] as const)(
    'reaches the contrast ratios of its text and focus pairs in %s',
    (selector) => {
      // Arrange
      const tokens = { ...themeTokens(':root'), ...themeTokens(selector) };

      // Act
      const failing = TEXT_PAIRS.map(([fg, bg, minimum]) => ({
        pair: `${fg} on ${bg}`,
        minimum,
        ratio: contrast(tokens[fg] ?? '', tokens[bg] ?? ''),
      })).filter(({ ratio, minimum }) => !(ratio >= minimum));

      // Assert
      expect(failing).toEqual([]);
    },
  );

  it.each([':root', '.dark'] as const)(
    'reads the rail text at 80% on the rail and on the current floor in %s',
    (selector) => {
      // Arrange
      const tokens = { ...themeTokens(':root'), ...themeTokens(selector) };
      const rail = tokens.rail ?? '';
      const text = tokens['rail-foreground'] ?? '';
      const currentFloor = over(text, 0.12, rail);

      // Act
      const ratios = [rail, currentFloor].map((surface) =>
        contrast(over(text, 0.8, surface), surface),
      );

      // Assert
      expect(ratios.every((ratio) => ratio >= 4.5)).toBe(true);
    },
  );

  it('reads "N waiting" on the rail: the current floor in full rail text, amber on other floors only where it reaches 4.5:1', () => {
    // Arrange
    const measure = (selector: ':root' | '.dark') => {
      const tokens = { ...themeTokens(':root'), ...themeTokens(selector) };
      const rail = tokens.rail ?? '';
      const text = tokens['rail-foreground'] ?? '';
      const warning = tokens.warning ?? '';
      const hovered = over(text, 0.1, rail);
      return {
        current: contrast(text, over(text, 0.12, rail)),
        amberOnRail: Math.min(contrast(warning, rail), contrast(warning, hovered)),
      };
    };

    // Act
    const light = measure(':root');
    const dark = measure('.dark');

    // Assert
    expect({
      current: [light.current >= 4.5, dark.current >= 4.5],
      amberReads: [light.amberOnRail >= 4.5, dark.amberOnRail >= 4.5],
    }).toEqual({ current: [true, true], amberReads: [false, true] });
  });

  it('measures contrast and hue correctly', () => {
    // Arrange / Act
    const blackOnWhite = contrast('#000000', '#ffffff');
    const orange = toOklch('#c0703a');
    const grey = toOklch('#808080');
    const alpha = toOklch('oklch(0.85 0.14 85 / 0.85)');

    // Assert
    expect(blackOnWhite).toBeCloseTo(21, 5);
    expect(orange?.h).toBeGreaterThan(20);
    expect(orange?.h).toBeLessThan(75);
    expect(orange?.c).toBeGreaterThan(0.03);
    expect(grey?.c).toBeLessThan(0.001);
    expect(alpha).toEqual({ l: 0.85, c: 0.14, h: 85 });
    expect(toOklch('var(--foreground)')).toBeUndefined();
    expect(over('#000000', 0.5, '#ffffff')).toBe('#808080');
    expect(over('var(--foreground)', 0.5, '#ffffff')).toBe('');
  });

  it('draws the office scene without the old warm hex colours, from the --scene-desk tokens', () => {
    // Arrange
    const oldWarm = ['#c0703a', '#b98d62', '#e2c39b', '#d9714f'];

    // Act
    const left = oldWarm.filter((hex) => officeScene.toLowerCase().includes(hex));

    // Assert
    expect(left).toEqual([]);
    expect(officeScene).toContain('var(--scene-desk)');
    expect(officeScene).toContain('var(--scene-desk-side)');
    expect(officeScene).toContain('var(--scene-planter)');
  });

  it('has no warm hex colour in the office scene', () => {
    // Arrange
    const hexes = officeScene.match(/#[0-9a-fA-F]{6}\b/g) ?? [];

    // Act
    const warm = hexes.filter((hex) => {
      const colour = toOklch(hex);
      return colour !== undefined && colour.c > 0.03 && colour.h >= 20 && colour.h <= 75;
    });

    // Assert
    expect(warm).toEqual([]);
  });
  it('sets the light and dark surface, text and brand colours of the palette', () => {
    // Arrange
    const palette = {
      background: ['#f6f7fb', '#0f1220'],
      foreground: ['#161a2b', '#e9ebf5'],
      card: ['#ffffff', '#181c2e'],
      popover: ['#ffffff', '#181c2e'],
      muted: ['#eef0f7', '#1e2338'],
      secondary: ['#eef0f7', '#1e2338'],
      'muted-foreground': ['#5b6178', '#9aa1bd'],
      border: ['#e2e5ef', '#2a3050'],
      primary: ['#4f46e5', '#8b8cff'],
      'primary-foreground': ['#ffffff', '#0f1220'],
      accent: ['#e8e7ff', '#262b52'],
      'accent-foreground': ['#2e2a8a', '#d6d8ff'],
      rail: ['#eef0f7', '#0b0d18'],
      brand: ['#4338ca', '#a5a6ff'],
    };
    const light = themeTokens(':root');
    const dark = themeTokens('.dark');

    // Act
    const set = Object.fromEntries(
      Object.keys(palette).map((name) => [name, [light[name], dark[name]]]),
    );

    // Assert
    expect(set).toEqual(palette);
  });

  it('keeps the sign, destructive and success colours as they were', () => {
    // Arrange
    const kept = {
      'sign-work': ['#0e7490', '#3ee8ff'],
      'sign-hand': ['#b45309', '#ffb547'],
      'sign-done': ['#047857', '#5dffb0'],
      'sign-failed': ['#be123c', '#ff5470'],
      'sign-quiet': ['#6d28d9', '#b9a4ff'],
      'sign-free': ['#536379', '#8ea3bd'],
      destructive: ['#c8323a', '#ff6b70'],
      success: ['#1f8a5b', '#3cc48a'],
    };
    const light = themeTokens(':root');
    const dark = themeTokens('.dark');

    // Act
    const set = Object.fromEntries(
      Object.keys(kept).map((name) => [name, [light[name], dark[name]]]),
    );

    // Assert
    expect(set).toEqual(kept);
  });

  it('gives "needs you" the raised-hand colours, with readable text on them', () => {
    // Arrange
    const light = themeTokens(':root');
    const dark = themeTokens('.dark');

    // Act
    const warning = [
      light.warning,
      light['warning-foreground'],
      dark.warning,
      dark['warning-foreground'],
    ];

    // Assert
    expect(warning).toEqual([light['sign-hand'], '#ffffff', dark['sign-hand'], '#1b1230']);
  });

  it('writes on the destructive colour in white in light and in dark ink in dark, both readable', () => {
    // Arrange
    const light = themeTokens(':root');
    const dark = themeTokens('.dark');

    // Act
    const ink = [light['destructive-foreground'], dark['destructive-foreground']];
    const ratios = [
      contrast(light['destructive-foreground'] ?? '', light.destructive ?? ''),
      contrast(dark['destructive-foreground'] ?? '', dark.destructive ?? ''),
    ];

    // Assert
    expect({ ink, readable: ratios.every((ratio) => ratio >= 4.5) }).toEqual({
      ink: ['#ffffff', '#1f0a0c'],
      readable: true,
    });
  });

  it('writes on the success colour in dark ink in light and in dark, both readable, since white reaches only 4.33:1 on it', () => {
    // Arrange
    const light = themeTokens(':root');
    const dark = themeTokens('.dark');

    // Act
    const ink = [light['success-foreground'], dark['success-foreground']];
    const ratios = [
      contrast(light['success-foreground'] ?? '', light.success ?? ''),
      contrast(dark['success-foreground'] ?? '', dark.success ?? ''),
    ];

    // Assert
    expect(contrast('#ffffff', light.success ?? '')).toBeLessThan(4.5);
    expect({ ink, readable: ratios.every((ratio) => ratio >= 4.5) }).toEqual({
      ink: ['#010604', '#04140c'],
      readable: true,
    });
  });

  it('writes on status fills with their foreground tokens, never in plain white anywhere in a file', () => {
    // Arrange
    const sources = Object.entries(uiSources);

    // Act
    const offenders = sources
      .filter(([, source]) => PLAIN_WHITE.test(source))
      .map(([path]) => path);

    // Assert
    expect(Object.keys(uiSources).length).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
    expect(officeScene).toContain(
      "done: { bg: 'var(--success)', fg: 'var(--success-foreground)' }",
    );
    expect(officeScene).toContain(
      "failed: { bg: 'var(--destructive)', fg: 'var(--destructive-foreground)' }",
    );
  });

  it('catches every spelling of plain white the status scan forbids', () => {
    // Arrange
    const spellings = [
      "fg: 'white'",
      'text-white',
      'text-[#fff]',
      'text-[#FFFFFF]',
      "color: '#fff'",
      "color: '#ffffff'",
      "fill: '#fff'",
      'fill="white"',
      "fill='#ffffff'",
      "color: 'white'",
      "fill: 'white'",
      'fg: "white"',
      'fill={"white"}',
      'stroke="white"',
      "stroke: '#FFF'",
      'text-white/80',
      'fill-white',
      'stroke-white',
      'text-[white]',
      'fill-[#ffffff]',
      "color: '#ffff'",
      "fill: '#ffffff80'",
      'text-[#FFFF]',
      'stroke-[#ffffffcc]',
      'rgb(255 255 255',
      'rgb(255 255 255 / 0.75)',
      'rgba(255, 255, 255, 0.5)',
    ];
    const fine = [
      'whitespace-nowrap',
      "color: 'var(--success-foreground)'",
      'fill="#1f2937"',
      "background: '#ffffff'",
      "background-color: '#fff'",
      "backgroundColor: 'white'",
      'bg-white',
      "color: '#fff8e1'",
      "color: '#fffff'",
      "color: '#ffffff8'",
      'text-white-smoke',
      'rgb(255 255 0)',
    ];

    // Act
    const caught = spellings.filter((spelling) => PLAIN_WHITE.test(spelling));
    const flagged = fine.filter((spelling) => PLAIN_WHITE.test(spelling));

    // Assert
    expect(caught).toEqual(spellings);
    expect(flagged).toEqual([]);
  });

  it('catches amber text on a warning tint in one class list, in a string or across a whole className, cn() or cva() call', () => {
    // Arrange
    const amber = [
      'className="bg-warning/15 text-warning"',
      "className='text-warning bg-warning/15'",
      "<span className={cn('bg-warning/15', 'text-warning')} />",
      "<span className={cn('bg-warning/15', cond && 'text-warning')} />",
      "<span className={cn(\n  'rounded bg-warning/15',\n  { 'text-warning': late },\n)} />",
      "cn('bg-warning/[0.15]', 'text-warning')",
      `className={['bg-warning/[15%]', late && "text-warning"].join(' ')}`,
      "const tone = 'bg-warning/10 text-warning';",
      "const badge = cva('rounded bg-warning/15', {\n  variants: { tone: { amber: 'text-warning' } },\n});",
      "cn('a\\')', 'bg-warning/15', 'text-warning')",
      "cn(\n  // close) here\n  'bg-warning/15',\n  /* it's ) */ 'text-warning',\n)",
      `cn(\`px-2 \${late ? \`ring-1\` : ''}\`, 'bg-warning/15', 'text-warning')`,
    ];
    const fine = [
      'className="bg-warning text-warning-foreground"',
      "<span className={cn('bg-warning/15', 'text-foreground')} />",
      "cn('bg-warning/15', late && 'text-warning-foreground')",
      '<b className="bg-warning/15 text-foreground" />\n<i className="text-warning" />',
      "<b className={cn('bg-warning/15')} /><i className={cn('text-warning')} />",
      "cn('bg-warning', 'text-warning')",
      "const badge = cva('rounded bg-warning/15', {\n  variants: { tone: { ink: 'text-foreground' } },\n});",
      "<b className={cn('it\\'s', 'bg-warning/15')} />\n<i className={cn('text-warning')} />",
      "<b className={cn(\n  // don't\n  'bg-warning/15',\n)} />\n<i className={cn('text-warning')} />",
      `<b className={cn(\`\${x ? \`it's\` : ''} bg-warning/15\`)} />\n<i className={cn('text-warning')} />`,
    ];

    // Act
    const caught = amber.filter(amberOnTint);
    const flagged = fine.filter(amberOnTint);

    // Assert
    expect(caught).toEqual(amber);
    expect(flagged).toEqual([]);
  });

  it('never writes amber text on a warning tint, since a tint is not a solid fill and amber misses 4.5:1 on it in light', () => {
    // Arrange
    const measure = (selector: ':root' | '.dark') => {
      const tokens = { ...themeTokens(':root'), ...themeTokens(selector) };
      const warning = tokens.warning ?? '';
      const tints = [tokens.card ?? '', tokens.background ?? ''].map((surface) =>
        over(warning, 0.15, surface),
      );
      return {
        amber: Math.min(...tints.map((tint) => contrast(warning, tint))),
        ink: Math.min(...tints.map((tint) => contrast(tokens.foreground ?? '', tint))),
      };
    };

    // Act
    const offenders = Object.entries(uiSources)
      .filter(([, source]) => amberOnTint(source))
      .map(([path]) => path);
    const light = measure(':root');
    const dark = measure('.dark');

    // Assert
    expect(offenders).toEqual([]);
    expect({
      amberReads: [light.amber >= 4.5, dark.amber >= 4.5],
      inkReads: [light.ink >= 4.5, dark.ink >= 4.5],
    }).toEqual({ amberReads: [false, true], inkReads: [true, true] });
  });

  it('lets notifications take their own clicks, even over an open dialog', () => {
    // Act
    const start = css.indexOf('.toaster {');
    const toaster = css.slice(start, css.indexOf('\n}', start));

    // Assert
    expect(toaster).toContain('pointer-events: auto;');
  });

  it('keeps the clicks of a notification on its way out of the stack, so none reaches what is under it', () => {
    // Act
    const start = css.indexOf('.toaster [data-sonner-toast][data-visible="false"] {');
    const leaving = css.slice(start, css.indexOf('\n}', start));

    // Assert
    expect(start).toBeGreaterThan(-1);
    expect(leaving).toContain('pointer-events: auto;');
  });
});
