import { Zip } from './Zip';

const openZip = (data: ArrayBuffer) => new Zip().open(data);

type Entry = {
  readonly name: string;
  readonly data: Uint8Array;
  readonly method?: number;
  readonly size?: number;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Deflates bytes the way a zip stores them, without a header. */
async function deflate(text: string): Promise<Uint8Array> {
  const stream = new Response(encoder.encode(text)).body!.pipeThrough(
    new CompressionStream('deflate-raw'),
  );
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function concat(chunks: readonly Uint8Array[]): ArrayBuffer {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out.buffer;
}

/** A zip of the entries, each stored as given with its method (0 stored, 8 deflated); `size` overrides its length. */
function zip(entries: readonly Entry[], comment = ''): ArrayBuffer {
  const chunks: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const { name, data, method = 0, size = data.length } of entries) {
    const nameBytes = encoder.encode(name);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(8, method, true);
    local.setUint32(18, size, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(10, method, true);
    central.setUint32(20, size, true);
    central.setUint16(28, nameBytes.length, true);
    central.setUint32(42, offset, true);
    directory.push(new Uint8Array(central.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const commentBytes = encoder.encode(comment);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(16, offset, true);
  end.setUint16(20, commentBytes.length, true);
  return concat([...chunks, ...directory, new Uint8Array(end.buffer), commentBytes]);
}

/** Where, in a zip of one entry "a.txt" holding one byte, its directory entry and the end record start. */
const LOCAL = 30 + 'a.txt'.length + 1;
const END = LOCAL + 46 + 'a.txt'.length;

/** Changes the 32-bit number at a byte of the file. */
function patch(data: ArrayBuffer, at: number, value: number): ArrayBuffer {
  new DataView(data).setUint32(at, value, true);
  return data;
}

describe('openZip', () => {
  it('lists the entries and reads stored and deflated ones', async () => {
    // Arrange
    const data = zip(
      [
        { name: 'a.txt', data: encoder.encode('stored text') },
        { name: 'b.xml', data: await deflate('<deflated/>'), method: 8 },
      ],
      'a comment',
    );

    // Act
    const [archive] = openZip(data);
    const [a] = await archive.read('a.txt');
    const [b] = await archive.read('b.xml');

    // Assert
    expect({ names: archive.names, a: decoder.decode(a), b: decoder.decode(b) }).toEqual({
      names: ['a.txt', 'b.xml'],
      a: 'stored text',
      b: '<deflated/>',
    });
  });

  it('refuses a file that is not a zip', () => {
    // Act
    const results = [
      openZip(encoder.encode('plain text, long enough to look for a directory').buffer),
      openZip(new ArrayBuffer(4)),
    ];

    // Assert
    expect(results.map(([, failure]) => failure?.reason)).toEqual(['not-a-zip', 'not-a-zip']);
  });

  it('refuses a directory that points outside the file or at something else', () => {
    // Arrange
    const outside = patch(zip([{ name: 'a.txt', data: encoder.encode('x') }]), END + 16, 9999);
    const elsewhere = patch(zip([{ name: 'a.txt', data: encoder.encode('x') }]), END + 16, 0);

    // Act
    const results = [openZip(outside), openZip(elsewhere)];

    // Assert
    expect(results.map(([, failure]) => failure?.reason)).toEqual(['damaged', 'damaged']);
  });

  it('cannot read an entry that is missing, damaged, corrupt or compressed another way', async () => {
    // Arrange
    const data = zip([
      { name: 'stored.txt', data: encoder.encode('x') },
      { name: 'corrupt.bin', data: new Uint8Array([0xff, 0xff, 0xff]), method: 8 },
      { name: 'bzip.bin', data: encoder.encode('x'), method: 12 },
    ]);
    const [archive] = openZip(data);
    const [moved] = openZip(
      patch(zip([{ name: 'a.txt', data: encoder.encode('x') }]), LOCAL + 42, 9999),
    );
    const [overwritten] = openZip(patch(zip([{ name: 'a.txt', data: encoder.encode('x') }]), 0, 0));

    // Act
    const failures = await Promise.all([
      archive.read('nothing.txt'),
      archive.read('corrupt.bin'),
      archive.read('bzip.bin'),
      moved.read('a.txt'),
      overwritten.read('a.txt'),
    ]);

    // Assert
    expect(failures.map(([, failure]) => failure?.reason)).toEqual([
      'missing',
      'damaged',
      'unsupported',
      'damaged',
      'damaged',
    ]);
  });
});
