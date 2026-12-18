import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { ZipFailure } from '../../domain/models/ZipFailure';

/**
 * A zip file (an Office document is one), read without a library: the central directory says where each entry is; a
 * stored entry is its bytes, a deflated one goes through the browser's own DecompressionStream. No zip64 and no
 * encryption, which Office documents do not use.
 */
export type ZipArchive = {
  /** The entries' names, folders included, in the directory's order. */
  readonly names: readonly string[];
  /** The entry's bytes; a failure when the archive has no such entry or it cannot be read. */
  read(name: string): Promise<Result<Uint8Array<ArrayBuffer>, ZipFailure>>;
};

type Entry = {
  readonly method: number;
  readonly compressedSize: number;
  readonly localOffset: number;
};

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;

/** Reads zip files. */
export class Zip {
  /** Opens a zip file from its bytes; a failure when it is not a zip or its directory is damaged. */
  open(data: ArrayBuffer): Result<ZipArchive, ZipFailure> {
    const view = new DataView(data);
    const bytes = new Uint8Array(data);
    const end = this.findEndOfDirectory(view);
    if (end < 0) return Fail(new ZipFailure('not-a-zip'));
    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    const entries = new Map<string, Entry>();
    const decoder = new TextDecoder();
    for (let i = 0; i < count; i++) {
      if (at + 46 > end || view.getUint32(at, true) !== DIRECTORY_ENTRY)
        return Fail(new ZipFailure('damaged'));
      const nameLength = view.getUint16(at + 28, true);
      const extraLength = view.getUint16(at + 30, true);
      const commentLength = view.getUint16(at + 32, true);
      const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      entries.set(name, {
        method: view.getUint16(at + 10, true),
        compressedSize: view.getUint32(at + 20, true),
        localOffset: view.getUint32(at + 42, true),
      });
      at += 46 + nameLength + extraLength + commentLength;
    }

    const read = async (name: string): Promise<Result<Uint8Array<ArrayBuffer>, ZipFailure>> => {
      const entry = entries.get(name);
      if (!entry) return Fail(new ZipFailure('missing'));
      const local = entry.localOffset;
      if (local + 30 > end || view.getUint32(local, true) !== LOCAL_HEADER)
        return Fail(new ZipFailure('damaged'));
      const start =
        local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const raw = bytes.subarray(start, start + entry.compressedSize);
      if (entry.method === STORED) return Ok(raw);
      if (entry.method === DEFLATED) return this.inflate(raw);
      return Fail(new ZipFailure('unsupported'));
    };
    return Ok({ names: [...entries.keys()], read });
  }

  /** Where the end-of-directory record starts, or -1 when there is none. */
  private findEndOfDirectory(view: DataView): number {
    // The record is 22 bytes, followed by a comment of at most 65535.
    const last = view.byteLength - 22;
    for (let at = last; at >= Math.max(0, last - 65535); at--) {
      if (view.getUint32(at, true) === END_OF_DIRECTORY) return at;
    }
    return -1;
  }

  private async inflate(
    raw: Uint8Array<ArrayBuffer>,
  ): Promise<Result<Uint8Array<ArrayBuffer>, ZipFailure>> {
    try {
      const stream = new Response(raw).body!.pipeThrough(new DecompressionStream('deflate-raw'));
      return Ok(new Uint8Array(await new Response(stream).arrayBuffer()));
    } catch {
      return Fail(new ZipFailure('damaged'));
    }
  }
}
