import { inflateRawSync } from 'node:zlib';

import type PptxGenJS from 'pptxgenjs';

import { PptxSlideFile } from './PptxSlideFile';

const PICTURE = new Uint8Array([137, 80, 78, 71]);
const SIZE = { width: 1280, height: 720 };

/** The names of the files a zip holds, read from its central directory. */
function entries(zip: Uint8Array): string[] {
  const bytes = Buffer.from(zip);
  const names: string[] = [];
  for (let at = bytes.indexOf('PK\x01\x02'); at >= 0; at = bytes.indexOf('PK\x01\x02', at + 4)) {
    const length = bytes.readUInt16LE(at + 28);
    names.push(bytes.subarray(at + 46, at + 46 + length).toString());
  }
  return names;
}

/** One file of a zip, inflated. */
function read(zip: Uint8Array, name: string): string {
  const bytes = Buffer.from(zip);
  const at = bytes.indexOf(`PK\x03\x04`, 0);
  for (let local = at; local >= 0; local = bytes.indexOf('PK\x03\x04', local + 4)) {
    const size = bytes.readUInt32LE(local + 18);
    const nameLength = bytes.readUInt16LE(local + 26);
    const extra = bytes.readUInt16LE(local + 28);
    if (bytes.subarray(local + 30, local + 30 + nameLength).toString() !== name) continue;
    const data = bytes.subarray(
      local + 30 + nameLength + extra,
      local + 30 + nameLength + extra + size,
    );
    return bytes.readUInt16LE(local + 8) === 8 ? inflateRawSync(data).toString() : data.toString();
  }
  return '';
}

describe('PptxSlideFile', () => {
  it('writes a slide per picture, at the slide’s size, with its title and speaker notes', async () => {
    // Arrange
    const writer = new PptxSlideFile();

    // Act
    const [file] = await writer.pptx(
      'Plan',
      [
        { title: 'Checkout', picture: PICTURE, notes: 'Say why.' },
        { title: 'Risks', picture: PICTURE },
      ],
      SIZE,
    );

    // Assert
    const names = entries(file!);
    expect({
      slides: names.filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length,
      notes: read(file!, 'ppt/notesSlides/notesSlide1.xml').includes('Say why.'),
      alt: read(file!, 'ppt/slides/slide1.xml').includes('descr="Checkout"'),
      size: read(file!, 'ppt/presentation.xml').includes('cx="12192000" cy="6858000"'),
    }).toEqual({ slides: 2, notes: true, alt: true, size: true });
  });

  it.each([
    [
      'comes out as something else',
      (): ReturnType<PptxGenJS['write']> => Promise.resolve('text'),
      'The presentation file came out empty.',
    ],
    [
      'cannot be written',
      (): ReturnType<PptxGenJS['write']> => Promise.reject(new Error('disk full')),
      'The presentation file could not be written: Error: disk full',
    ],
  ])('fails when the file %s', async (_, write, message) => {
    // Arrange
    class FailingFile extends PptxSlideFile {
      protected override write(_presentation: PptxGenJS): ReturnType<PptxGenJS['write']> {
        return write();
      }
    }
    const writer = new FailingFile();

    // Act
    const [, failure] = await writer.pptx('Plan', [{ title: 'One', picture: PICTURE }], SIZE);

    // Assert
    expect(failure?.message).toBe(message);
  });
});
