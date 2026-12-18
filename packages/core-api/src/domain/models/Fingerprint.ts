import { Injectable } from '@nestjs/common';

/** A text's fingerprint, which tells a text as shipped from one that changed. */
@Injectable()
export class Fingerprint {
  /**
   * A text's fingerprint: FNV-1a, as eight hex digits. It tells a built-in still as the office shipped it from one the user
   * changed.
   */
  fingerprint(text: string): string {
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
  }
}
