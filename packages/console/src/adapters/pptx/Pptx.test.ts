import type { Deck, Item } from '../../domain/models/Deck.types';
import { Zip } from '../zip/Zip';
import { OfficeXml } from './OfficeXml';
import { Pptx } from './Pptx';
import { PptxColors } from './PptxColors';
import { PptxPlaceholders } from './PptxPlaceholders';
import { PptxText } from './PptxText';

const xml = new OfficeXml();
const colors = new PptxColors(xml);
const placeholders = new PptxPlaceholders(xml);
const pptx = new Pptx(
  new Zip(),
  xml,
  colors,
  placeholders,
  new PptxText(xml, colors, placeholders),
);
const readDeck = (data: ArrayBuffer) => pptx.read(data);

type Parts = Record<string, string | Uint8Array>;

const encoder = new TextEncoder();

/** A zip of stored (uncompressed) entries; `methods` gives an entry another compression method. */
function zip(parts: Parts, methods: Record<string, number> = {}): ArrayBuffer {
  const chunks: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(parts)) {
    const nameBytes = encoder.encode(name);
    const data = typeof content === 'string' ? encoder.encode(content) : content;
    const method = methods[name] ?? 0;
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(8, method, true);
    local.setUint32(18, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(10, method, true);
    central.setUint32(20, data.length, true);
    central.setUint16(28, nameBytes.length, true);
    central.setUint32(42, offset, true);
    directory.push(new Uint8Array(central.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, Object.keys(parts).length, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...directory, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of all) {
    out.set(c, at);
    at += c.length;
  }
  return out.buffer;
}

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
type Rel = readonly [id: string, type: string, target: string];
const rels = (items: readonly Rel[], extra = '') =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items
    .map(
      ([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`,
    )
    .join('')}${extra}</Relationships>`;
const xfrm = (x: number, y: number, w: number, h: number, attrs = '') =>
  `<a:xfrm${attrs}><a:off x="${x * 9525}" y="${y * 9525}"/><a:ext cx="${w * 9525}" cy="${h * 9525}"/></a:xfrm>`;
const solid = (color: string) => `<a:solidFill>${color}</a:solidFill>`;
const srgb = (hex: string, modifiers = '') => `<a:srgbClr val="${hex}">${modifiers}</a:srgbClr>`;

type ShapeOptions = { readonly ph?: string; readonly body?: string; readonly style?: string };
const sp = (spPr: string, { ph = '', body = '', style = '' }: ShapeOptions = {}) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="9" name="Shape"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${spPr}</p:spPr>${style}${body}</p:sp>`;
const txBody = (paragraphs: string, bodyPr = '<a:bodyPr/>', lstStyle = '') =>
  `<p:txBody>${bodyPr}${lstStyle}${paragraphs}</p:txBody>`;
const p = (runs: string, pPr = '') => `<a:p>${pPr}${runs}</a:p>`;
const r = (words: string, rPr = '') => `<a:r>${rPr}<a:t>${words}</a:t></a:r>`;
const tree = (items: string) => `<p:spTree><p:nvGrpSpPr/><p:grpSpPr/>${items}</p:spTree>`;
const slide = (items: string, { bg = '', attrs = '', after = '' } = {}) =>
  `<p:sld ${NS}${attrs}><p:cSld>${bg}${tree(items)}</p:cSld>${after}</p:sld>`;

const THEME = `<a:theme ${NS}><a:themeElements><a:clrScheme name="x"><a:dk1>${srgb('111111')}</a:dk1><a:lt1>${srgb('FFFFFF')}</a:lt1><a:dk2><a:sysClr val="windowText" lastClr="222222"/></a:dk2><a:lt2/><a:accent1>${srgb('D1005D')}</a:accent1></a:clrScheme><a:fontScheme name="f"><a:majorFont><a:latin typeface="Montserrat"/></a:majorFont><a:minorFont><a:latin typeface="Inter"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`;
const MASTER = `<p:sldMaster ${NS}><p:cSld><p:bg><p:bgPr>${solid(srgb('F4F4F4'))}</p:bgPr></p:bg>${tree(
  sp(xfrm(10, 10, 100, 50), { ph: '<p:ph type="title"/>' }),
)}</p:cSld><p:clrMap bg1="lt1" tx1="dk1"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400" b="1">${solid(
  '<a:schemeClr val="tx1"/>',
)}</a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr marL="228600" indent="-228600"><a:buChar char="•"/><a:defRPr sz="2800"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1200"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
const LAYOUT = `<p:sldLayout ${NS}><p:cSld>${tree(
  sp(xfrm(48, 24, 864, 80), { ph: '<p:ph type="title"/>' }) +
    sp(xfrm(48, 120, 864, 380), { ph: '<p:ph idx="1"/>' }),
)}</p:cSld></p:sldLayout>`;

type SlidePart =
  | string
  | { readonly xml: string; readonly rels?: readonly Rel[]; readonly layout?: boolean };

/** A deck of the slides, each on the one layout (unless told otherwise), with the parts given added or replaced. */
function deckOf(slides: readonly SlidePart[], parts: Parts = {}): Parts {
  const out: Parts = {
    'ppt/presentation.xml': `<p:presentation ${NS}><p:sldIdLst>${slides
      .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 10}"/>`)
      .join('')}</p:sldIdLst><p:sldSz cx="${960 * 9525}" cy="${540 * 9525}"/></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': rels(
      slides.map((_, i) => [`rId${i + 10}`, 'slide', `slides/slide${i + 1}.xml`]),
    ),
    'ppt/theme/theme1.xml': THEME,
    'ppt/slideMasters/slideMaster1.xml': MASTER,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([
      ['rId1', 'theme', '../theme/theme1.xml'],
    ]),
    'ppt/slideLayouts/slideLayout1.xml': LAYOUT,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([
      ['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml'],
    ]),
  };
  slides.forEach((s, i) => {
    const { xml, rels: more = [], layout = true } = typeof s === 'string' ? { xml: s } : s;
    out[`ppt/slides/slide${i + 1}.xml`] = xml;
    const all: Rel[] = layout
      ? [...more, ['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']]
      : [...more];
    out[`ppt/slides/_rels/slide${i + 1}.xml.rels`] = rels(all);
  });
  return { ...out, ...parts };
}

async function read(parts: Parts): Promise<Deck> {
  const [deck, failure] = await readDeck(zip(parts));
  if (failure) throw new Error(`The test deck could not be read: ${failure.reason}`);
  return deck;
}

type Shape = Extract<Item, { kind: 'shape' }>;
const shapes = (items: readonly Item[]) => items.filter((i): i is Shape => i.kind === 'shape');
const shapesOf = async (parts: Parts, index = 0) =>
  shapes((await read(parts)).slides[index]!.items);

/** Two slides, listed out of file order; the title placeholder takes its place from the layout and its style from the master. */
const DECK = deckOf([
  slide(
    sp('', {
      ph: '<p:ph type="title"/>',
      body: txBody(p(r('What we delivered', '<a:rPr lang="en-US"/>'))),
    }) +
      sp('', {
        ph: '<p:ph idx="1"/>',
        body: txBody(p(r('394 work items')) + p(r('in three months', '<a:rPr sz="2000" i="1"/>'))),
      }) +
      sp(
        `${xfrm(600, 400, 200, 100)}<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>${solid('<a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr>')}`,
      ),
  ),
  slide('', { bg: `<p:bg><p:bgPr>${solid('<a:schemeClr val="accent1"/>')}</p:bgPr></p:bg>` }),
]);
DECK['ppt/presentation.xml'] = String(DECK['ppt/presentation.xml']).replace(
  '<p:sldId id="256" r:id="rId10"/><p:sldId id="257" r:id="rId11"/>',
  '<p:sldId id="257" r:id="rId11"/><p:sldId id="256" r:id="rId10"/>',
);

describe('readDeck', () => {
  beforeEach(() => {
    let made = 0;
    URL.createObjectURL = vi.fn(() => `blob:picture-${++made}`);
  });

  it('reads the slides in the deck’s order, at its size, over their backgrounds', async () => {
    // Act
    const deck = await read(DECK);

    // Assert
    expect({
      width: deck.width,
      height: deck.height,
      backgrounds: deck.slides.map((s) => s.background),
    }).toEqual({
      width: 960,
      height: 540,
      backgrounds: ['#d1005d', '#f4f4f4'],
    });
  });

  it('places a placeholder where its layout puts it, styled by the master and the theme', async () => {
    // Act
    const [title, body, card] = await shapesOf(DECK, 1);

    // Assert
    expect(title!.box).toMatchObject({ x: 48, y: 24, w: 864, h: 80 });
    expect(title!.text!.paragraphs[0]).toMatchObject({
      align: 'center',
      runs: [
        { text: 'What we delivered', size: 44, bold: true, color: '#111111', font: 'Montserrat' },
      ],
    });
    expect(
      body!.text!.paragraphs.map((para) => ({
        bullet: para.bullet,
        marginLeft: para.marginLeft,
        indent: para.indent,
        size: para.runs[0]!.size,
        italic: para.runs[0]!.italic,
      })),
    ).toEqual([
      { bullet: '•', marginLeft: 24, indent: -24, size: 28, italic: false },
      { bullet: '•', marginLeft: 24, indent: -24, size: 20, italic: true },
    ]);
    expect(card).toMatchObject({
      geometry: 'ellipse',
      fill: '#69002f',
      box: { x: 600, y: 400, w: 200, h: 100 },
      text: null,
    });
  });

  it('refuses a file that is not a presentation', async () => {
    // Arrange
    const files = [
      encoder.encode('plain text, long enough to look for a zip directory in').buffer,
      zip({ 'word/document.xml': '<w:document/>' }),
      zip({ 'ppt/presentation.xml': '<p:presentation' }),
      zip(DECK, { 'ppt/slides/slide1.xml': 12 }),
      new Uint8Array(
        [...new Uint8Array(zip({ 'a.xml': '<a/>' }))].map((b, i, all) =>
          i === all.length - 6 ? 9 : b,
        ),
      ).buffer,
    ];

    // Act
    const results = await Promise.all(files.map(readDeck));

    // Assert
    expect(results.map(([, failure]) => failure?.reason)).toEqual([
      'not-a-zip',
      'not-a-presentation',
      'not-a-presentation',
      'damaged',
      'damaged',
    ]);
  });

  it('reads a deck without a size, a layout or a theme: 960 by 540, white slides, black text', async () => {
    // Arrange
    const parts = deckOf(
      [{ xml: slide(sp(xfrm(0, 0, 100, 50), { body: txBody(p(r('Hello'))) })), layout: false }],
      {
        'ppt/presentation.xml': `<p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId10"/><p:sldId id="257" r:id="rId99"/><p:sldId id="258"/></p:sldIdLst></p:presentation>`,
      },
    );

    // Act
    const deck = await read(parts);

    // Assert
    expect({
      width: deck.width,
      height: deck.height,
      slides: deck.slides.length,
      background: deck.slides[0]!.background,
      run: shapes(deck.slides[0]!.items)[0]!.text!.paragraphs[0]!.runs[0],
    }).toEqual({
      width: 960,
      height: 540,
      slides: 1,
      background: '#ffffff',
      run: {
        text: 'Hello',
        size: 18,
        bold: false,
        italic: false,
        underline: false,
        color: '#000000',
        font: null,
      },
    });
  });

  it('reads colours: hex, scheme, system, preset and percentages, with their tints and shades', async () => {
    // Arrange
    const fills = [
      srgb('336699'),
      '<a:schemeClr val="tx1"/>',
      '<a:schemeClr val="dk2"/>',
      '<a:schemeClr val="accent6"/>',
      '<a:sysClr val="window"/>',
      '<a:sysClr val="windowText"/>',
      '<a:prstClr val="red"/>',
      '<a:prstClr val="chartreuse"/>',
      '<a:scrgbClr r="100000" g="50000" b="0"/>',
      '<a:hslClr hue="0" sat="0" lum="0"/>',
      srgb('33CC66', '<a:lumMod val="50000"/>'),
      srgb('3366CC', '<a:lumMod val="75000"/><a:lumOff val="25000"/>'),
      srgb('CC6633', '<a:lumOff val="10000"/>'),
      srgb('FFCCCC', '<a:lumMod val="90000"/>'),
      srgb('808080', '<a:lumMod val="50000"/>'),
      srgb('000000', '<a:tint val="50000"/>'),
      srgb('FFFFFF', '<a:shade val="50000"/>'),
      srgb('FF0000', '<a:alpha val="50000"/><a:satMod val="120000"/>'),
    ];
    const parts = deckOf([
      slide(fills.map((color) => sp(xfrm(0, 0, 10, 10) + solid(color))).join('')),
    ]);

    // Act
    const found = (await shapesOf(parts)).map((s) => s.fill);

    // Assert
    expect(found).toEqual([
      '#336699',
      '#111111',
      '#222222',
      null,
      '#ffffff',
      '#000000',
      '#ff0000',
      null,
      '#ff8000',
      null,
      '#196633',
      '#668cd9',
      '#d6855c',
      '#ff9e9e',
      '#404040',
      '#808080',
      '#808080',
      'rgba(255, 0, 0, 0.50)',
    ]);
  });

  it('draws pictures once per file, as pictures, shape fills and backgrounds', async () => {
    // Arrange
    const pic = (embed: string, spPr: string, ph = '') =>
      `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture"/><p:cNvPicPr/><p:nvPr>${ph}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${embed}"/></p:blipFill><p:spPr>${spPr}</p:spPr></p:pic>`;
    const layout = `<p:sldLayout ${NS}><p:cSld>${tree(pic('', xfrm(500, 50, 400, 300), '<p:ph type="pic" idx="2"/>'))}</p:cSld></p:sldLayout>`;
    const parts = deckOf(
      [
        {
          xml: slide(
            pic('rId2', xfrm(10, 20, 30, 40)) +
              pic('rId3', xfrm(50, 60, 70, 80)) +
              pic('rId4', xfrm(0, 0, 10, 10)) +
              pic('rId5', xfrm(0, 0, 10, 10)) +
              pic('rId2', '', '<p:ph type="pic" idx="2"/>') +
              sp(`${xfrm(0, 0, 100, 100)}<a:blipFill><a:blip r:embed="rId2"/></a:blipFill>`),
            {
              bg: '<p:bg><p:bgPr><a:blipFill><a:blip r:embed="rId3"/></a:blipFill></p:bgPr></p:bg>',
            },
          ),
          rels: [
            ['rId2', 'image', '../media/image1.png'],
            ['rId3', 'image', '/ppt/media/./image1.png'],
            ['rId4', 'image', '../media/missing.png'],
          ],
        },
      ],
      {
        'ppt/slideLayouts/slideLayout1.xml': layout,
        'ppt/media/image1.png': new Uint8Array([137, 80, 78, 71]),
        'ppt/media/clip.mp4': new Uint8Array([0, 0, 0]),
      },
    );
    parts['ppt/slides/_rels/slide1.xml.rels'] = String(
      parts['ppt/slides/_rels/slide1.xml.rels'],
    ).replace(
      '</Relationships>',
      `<Relationship Id="rId5" Type="${REL}/image" Target="https://example.com/a.png" TargetMode="External"/><Relationship Type="${REL}/image" Target="../media/image1.png"/></Relationships>`,
    );

    // Act
    const deck = await read(parts);

    // Assert
    const [only] = deck.slides;
    expect({
      urls: deck.urls,
      background: only!.background,
      backgroundImage: only!.backgroundImage,
      items: only!.items.map((item) =>
        item.kind === 'image'
          ? { src: item.src, x: item.box.x }
          : item.kind === 'shape'
            ? { image: item.image }
            : item.kind,
      ),
    }).toEqual({
      urls: ['blob:picture-1'],
      background: '#ffffff',
      backgroundImage: 'blob:picture-1',
      items: [
        { src: 'blob:picture-1', x: 10 },
        { src: 'blob:picture-1', x: 50 },
        { src: 'blob:picture-1', x: 500 },
        { image: 'blob:picture-1' },
      ],
    });
  });

  it('places what a group holds inside the group, scaled, rotated and flipped', async () => {
    // Arrange
    const group = (spPr: string, items: string) =>
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="3" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${spPr}</p:grpSpPr>${items}</p:grpSp>`;
    const inner = group(xfrm(200, 0, 100, 100), sp(xfrm(10, 10, 20, 20)));
    const outer = group(
      `<a:xfrm><a:off x="${100 * 9525}" y="${100 * 9525}"/><a:ext cx="${200 * 9525}" cy="${100 * 9525}"/><a:chOff x="0" y="0"/><a:chExt cx="${400 * 9525}" cy="${200 * 9525}"/></a:xfrm>`,
      sp(xfrm(40, 20, 100, 50, ' rot="5400000" flipH="1"')) + inner,
    );
    const parts = deckOf([slide(outer + group('', sp(xfrm(0, 0, 1, 1))))]);

    // Act
    const boxes = (await shapesOf(parts)).map((s) => s.box);

    // Assert
    expect(boxes).toEqual([
      { x: 120, y: 110, w: 50, h: 25, rotation: 90, flipH: true, flipV: false },
      { x: 210, y: 110, w: 20, h: 20, rotation: 0, flipH: false, flipV: false },
    ]);
  });

  it('reads lines, outlines and fills, from the shape or from its style', async () => {
    // Arrange
    const cxn = (spPr: string, style = '') =>
      `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="4" name="Line"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${spPr}</p:spPr>${style}</p:cxnSp>`;
    const style = (ref: string) => `<p:style>${ref}</p:style>`;
    const parts = deckOf([
      slide(
        cxn(`${xfrm(0, 0, 100, 0, ' flipV="1"')}<a:ln w="19050">${solid(srgb('00FF00'))}</a:ln>`) +
          cxn(xfrm(0, 0, 100, 0)) +
          cxn(
            xfrm(0, 0, 100, 0),
            style('<a:lnRef idx="1"><a:schemeClr val="accent1"/></a:lnRef>'),
          ) +
          cxn('') +
          sp(`${xfrm(0, 0, 10, 10)}<a:noFill/><a:ln><a:noFill/></a:ln>`) +
          sp(xfrm(0, 0, 10, 10), {
            style: style(
              '<a:lnRef idx="0"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef>',
            ),
          }) +
          sp(
            `${xfrm(0, 0, 10, 10)}<a:prstGeom prst="roundRect"/><a:gradFill><a:gsLst><a:gs pos="0">${srgb('123456')}</a:gs></a:gsLst></a:gradFill>`,
          ) +
          sp(`${xfrm(0, 0, 10, 10)}<a:prstGeom prst="star5"/>`, {
            style: style(
              '<a:fillRef idx="0"/><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef>',
            ),
            body: txBody(p(r('On a star'))),
          }),
      ),
    ]);

    // Act
    const items = (await read(parts)).slides[0]!.items;

    // Assert
    expect(
      items.map((item) =>
        item.kind === 'line'
          ? { line: item.line, flipV: item.box.flipV }
          : item.kind === 'shape'
            ? {
                geometry: item.geometry,
                fill: item.fill,
                line: item.line,
                color: item.text?.paragraphs[0]?.runs[0]?.color,
              }
            : item.kind,
      ),
    ).toEqual([
      { line: { color: '#00ff00', width: 2 }, flipV: true },
      { line: { color: '#000000', width: 1 }, flipV: false },
      { line: { color: '#d1005d', width: 1 }, flipV: false },
      { geometry: 'rect', fill: null, line: null, color: undefined },
      { geometry: 'rect', fill: '#d1005d', line: null, color: undefined },
      { geometry: 'roundRect', fill: '#123456', line: null, color: undefined },
      { geometry: 'rect', fill: null, line: null, color: '#ffffff' },
    ]);
  });

  it('reads tables, and stands in boxes for charts, diagrams and other objects', async () => {
    // Arrange
    const frame = (uri: string, data: string) =>
      `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="6" name="Frame"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="${300 * 9525}" cy="${100 * 9525}"/></p:xfrm><a:graphic><a:graphicData uri="${uri}">${data}</a:graphicData></a:graphic></p:graphicFrame>`;
    const cell = (attrs: string, inner: string) => `<a:tc${attrs}>${inner}</a:tc>`;
    const table = `<a:tbl><a:tblGrid><a:gridCol w="${100 * 9525}"/><a:gridCol w="${200 * 9525}"/></a:tblGrid><a:tr h="${40 * 9525}">${cell(
      ' gridSpan="2"',
      `<a:txBody><a:bodyPr/>${p(r('Total'))}</a:txBody><a:tcPr>${solid(srgb('EEEEEE'))}</a:tcPr>`,
    )}${cell(' hMerge="1"', '<a:txBody><a:bodyPr/><a:p/></a:txBody>')}</a:tr><a:tr h="${40 * 9525}">${cell('', '<a:tcPr/>')}${cell(
      ' vMerge="1"',
      '',
    )}</a:tr></a:tbl>`;
    const parts = deckOf([
      slide(
        frame('http://schemas.openxmlformats.org/drawingml/2006/table', table) +
          frame('http://schemas.openxmlformats.org/drawingml/2006/chart', '') +
          frame('http://schemas.openxmlformats.org/drawingml/2006/diagram', '') +
          frame('http://schemas.openxmlformats.org/presentationml/2006/ole', '') +
          '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="7" name="Lost"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr></p:graphicFrame>',
      ),
    ]);

    // Act
    const [grid, ...others] = (await read(parts)).slides[0]!.items;

    // Assert
    expect(grid).toMatchObject({
      kind: 'table',
      columns: [100, 200],
      rows: [
        {
          height: 40,
          cells: [
            {
              span: 2,
              fill: '#eeeeee',
              text: { paragraphs: [{ runs: [{ text: 'Total', size: 12 }] }] },
            },
          ],
        },
        { height: 40, cells: [{ span: 1, fill: null, text: { anchor: 'top', paragraphs: [] } }] },
      ],
    });
    expect(others.map((item) => (item.kind === 'other' ? item.label : item.kind))).toEqual([
      'chart',
      'diagram',
      'object',
    ]);
  });

  it('reads text: fonts, breaks, fields, insets, anchoring and shrinking to fit', async () => {
    // Arrange
    const runs =
      r('Heading ', '<a:rPr b="0" u="sng"><a:latin typeface="+mj-lt"/></a:rPr>') +
      r('body ', '<a:rPr u="none"><a:latin typeface="+mn-lt"/></a:rPr>') +
      r('serif', '<a:rPr b="true"><a:latin typeface="Georgia"/></a:rPr>') +
      '<a:br/><a:r><a:t></a:t></a:r>' +
      '<a:fld id="{1}" type="slidenum"><a:t>7</a:t></a:fld>';
    const bodyPr =
      '<a:bodyPr anchor="ctr" lIns="0"><a:normAutofit fontScale="50000" lnSpcReduction="20000"/></a:bodyPr>';
    const parts = deckOf([
      slide(
        sp(xfrm(0, 0, 100, 100), { body: txBody(p(runs), bodyPr) }) +
          sp(xfrm(0, 0, 100, 100), {
            body: txBody(p('<a:br/>') + p(''), '<a:bodyPr anchor="b"/>'),
          }) +
          sp(xfrm(0, 0, 100, 100), { body: txBody(p(r('Bottom')), '<a:bodyPr anchor="b"/>') }),
      ),
    ]);

    // Act
    const [fitted, empty, bottom] = await shapesOf(parts);

    // Assert
    expect(fitted!.text).toEqual({
      anchor: 'middle',
      inset: [0, 4.8, 9.6, 4.8],
      paragraphs: [
        {
          align: 'left',
          level: 0,
          bullet: null,
          spaceBefore: 0,
          spaceAfter: 0,
          marginLeft: 0,
          indent: 0,
          lineHeight: 0.96,
          size: 6,
          runs: [
            {
              text: 'Heading ',
              size: 6,
              bold: false,
              italic: false,
              underline: true,
              color: '#111111',
              font: 'Montserrat',
            },
            {
              text: 'body ',
              size: 6,
              bold: false,
              italic: false,
              underline: false,
              color: '#111111',
              font: 'Inter',
            },
            {
              text: 'serif',
              size: 6,
              bold: true,
              italic: false,
              underline: false,
              color: '#111111',
              font: 'Georgia',
            },
            {
              text: '\n',
              size: 6,
              bold: false,
              italic: false,
              underline: false,
              color: '#111111',
              font: 'Inter',
            },
            {
              text: '7',
              size: 6,
              bold: false,
              italic: false,
              underline: false,
              color: '#111111',
              font: 'Inter',
            },
          ],
        },
      ],
    });
    expect({ empty: empty!.text, anchor: bottom!.text!.anchor }).toEqual({
      empty: null,
      anchor: 'bottom',
    });
  });

  it('numbers and spaces paragraphs, and keeps an empty one as tall as its end mark', async () => {
    // Arrange
    const numbered = '<a:buAutoNum type="arabicPeriod"/>';
    const paragraphs =
      p(
        r('One'),
        `<a:pPr algn="r">${numbered}<a:spcBef><a:spcPts val="1200"/></a:spcBef></a:pPr>`,
      ) +
      p(
        r('Two'),
        `<a:pPr>${numbered}<a:spcAft><a:spcPts val="600"/></a:spcAft><a:lnSpc><a:spcPct val="200000"/></a:lnSpc></a:pPr>`,
      ) +
      p(r('Nested'), `<a:pPr lvl="1">${numbered}</a:pPr>`) +
      p(r('Plain'), '<a:pPr><a:buNone/><a:spcBef><a:spcPct val="50000"/></a:spcBef></a:pPr>') +
      p(r('One again'), `<a:pPr>${numbered}</a:pPr>`) +
      p('<a:endParaRPr sz="2400"/>', `<a:pPr>${numbered}</a:pPr>`);
    const parts = deckOf([slide(sp(xfrm(0, 0, 100, 100), { body: txBody(paragraphs) }))]);

    // Act
    const [shape] = await shapesOf(parts);

    // Assert
    expect(
      shape!.text!.paragraphs.map(({ runs, ...rest }) => ({
        ...rest,
        text: runs.map((run) => run.text).join(''),
      })),
    ).toEqual([
      {
        align: 'right',
        level: 0,
        bullet: '1.',
        spaceBefore: 16,
        spaceAfter: 0,
        marginLeft: 24,
        indent: -24,
        lineHeight: 1.2,
        size: 12,
        text: 'One',
      },
      {
        align: 'left',
        level: 0,
        bullet: '2.',
        spaceBefore: 0,
        spaceAfter: 8,
        marginLeft: 24,
        indent: -24,
        lineHeight: 2.4,
        size: 12,
        text: 'Two',
      },
      {
        align: 'left',
        level: 1,
        bullet: '1.',
        spaceBefore: 0,
        spaceAfter: 0,
        marginLeft: 60,
        indent: -24,
        lineHeight: 1.2,
        size: 18,
        text: 'Nested',
      },
      {
        align: 'left',
        level: 0,
        bullet: null,
        spaceBefore: 0,
        spaceAfter: 0,
        marginLeft: 0,
        indent: 0,
        lineHeight: 1.2,
        size: 12,
        text: 'Plain',
      },
      {
        align: 'left',
        level: 0,
        bullet: '1.',
        spaceBefore: 0,
        spaceAfter: 0,
        marginLeft: 24,
        indent: -24,
        lineHeight: 1.2,
        size: 12,
        text: 'One again',
      },
      {
        align: 'left',
        level: 0,
        bullet: null,
        spaceBefore: 0,
        spaceAfter: 0,
        marginLeft: 0,
        indent: 0,
        lineHeight: 1.2,
        size: 24,
        text: '',
      },
    ]);
  });

  it('matches placeholders to the layout and the master by index or by kind, and drops one with nowhere to go', async () => {
    // Arrange
    const words = (text: string) => txBody(p(r(text)));
    const layout = `<p:sldLayout ${NS}><p:cSld>${tree(
      sp(xfrm(48, 24, 864, 80), { ph: '<p:ph type="title"/>' }) +
        sp(xfrm(48, 120, 864, 380), {
          ph: '<p:ph idx="1"/>',
          body: txBody(
            '<a:p/>',
            '<a:bodyPr anchor="b" tIns="0"/>',
            `<a:lstStyle><a:lvl1pPr><a:defRPr sz="3200">${solid('<a:schemeClr val="accent1"/>')}</a:defRPr></a:lvl1pPr></a:lstStyle>`,
          ),
        }),
    )}</p:cSld></p:sldLayout>`;
    const parts = deckOf(
      [
        slide(
          sp('', { ph: '<p:ph type="ctrTitle"/>', body: words('Centred title') }) +
            sp('', { ph: '<p:ph type="subTitle" idx="7"/>', body: words('Subtitle') }) +
            sp(xfrm(800, 500, 100, 20), {
              ph: '<p:ph type="dt" idx="10"/>',
              body: words('Today'),
            }) +
            sp('', { ph: '<p:ph type="sldNum" idx="12"/>', body: words('12') }),
        ),
      ],
      { 'ppt/slideLayouts/slideLayout1.xml': layout },
    );

    // Act
    const found = await shapesOf(parts);

    // Assert
    expect(
      found.map((s) => {
        const [run] = s.text!.paragraphs[0]!.runs;
        return {
          x: s.box.x,
          y: s.box.y,
          anchor: s.text!.anchor,
          top: s.text!.inset[1],
          size: run!.size,
          color: run!.color,
          font: run!.font,
        };
      }),
    ).toEqual([
      { x: 48, y: 24, anchor: 'top', top: 4.8, size: 44, color: '#111111', font: 'Montserrat' },
      { x: 48, y: 120, anchor: 'bottom', top: 0, size: 32, color: '#d1005d', font: 'Inter' },
      { x: 800, y: 500, anchor: 'top', top: 4.8, size: 12, color: '#111111', font: 'Inter' },
    ]);
  });

  it('draws the master’s and the layout’s own shapes under the slide’s, unless the slide hides them', async () => {
    // Arrange
    const master = MASTER.replace(
      tree(sp(xfrm(10, 10, 100, 50), { ph: '<p:ph type="title"/>' })),
      tree(sp(xfrm(1, 1, 1, 1) + solid(srgb('AA0000')))),
    );
    const layout = `<p:sldLayout ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${tree(
      sp(xfrm(2, 2, 2, 2) + solid(srgb('00AA00'))),
    )}</p:cSld><p:clrMapOvr><a:overrideClrMapping bg1="dk1" tx1="lt1"/></p:clrMapOvr></p:sldLayout>`;
    const own = sp(xfrm(3, 3, 3, 3) + solid(srgb('0000AA')), {
      body: txBody(p(r('Light on dark'))),
    });
    const parts = deckOf(
      [
        slide(own, { bg: '<p:bg><p:bgPr><a:noFill/></p:bgPr></p:bg>' }),
        slide(own, {
          attrs: ' showMasterSp="0"',
          after: '<p:clrMapOvr><a:overrideClrMapping bg1="lt1" tx1="dk1"/></p:clrMapOvr>',
        }),
      ],
      { 'ppt/slideMasters/slideMaster1.xml': master, 'ppt/slideLayouts/slideLayout1.xml': layout },
    );

    // Act
    const deck = await read(parts);

    // Assert
    expect(
      deck.slides.map((s) => ({
        background: s.background,
        fills: shapes(s.items).map((shape) => shape.fill),
        color: shapes(s.items).at(-1)!.text!.paragraphs[0]!.runs[0]!.color,
      })),
    ).toEqual([
      { background: '#111111', fills: ['#aa0000', '#00aa00', '#0000aa'], color: '#ffffff' },
      { background: '#ffffff', fills: ['#0000aa'], color: '#111111' },
    ]);
  });
});

describe('Pptx', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  describe('Behavior', () => {
    it('fetches a deck and reads it', async () => {
      // Arrange
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(zip(DECK)));

      // Act
      const [deck] = await pptx.load('/raw/deck.pptx');

      // Assert
      expect(deck?.slides.length).toBe(2);
    });

    it('lets go of the pictures a deck read', () => {
      // Arrange
      URL.revokeObjectURL = vi.fn();

      // Act
      pptx.release({ width: 960, height: 540, slides: [], urls: ['blob:a', 'blob:b'] });

      // Assert
      expect(vi.mocked(URL.revokeObjectURL).mock.calls).toEqual([['blob:a'], ['blob:b']]);
    });
  });

  describe('Error handling', () => {
    it('cannot read a deck the server does not give, or that cannot be fetched', async () => {
      // Arrange
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response('missing', { status: 404 }))
        .mockRejectedValueOnce(new Error('offline'));

      // Act
      const results = [await pptx.load('/raw/a.pptx'), await pptx.load('/raw/b.pptx')];

      // Assert
      expect(results.map(([, failure]) => failure?.reason)).toEqual(['unreachable', 'unreachable']);
    });
  });
});
