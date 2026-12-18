import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

/** Where a deck's pages go for Chrome to open them, as files: a deck can be too big for an address. */
@Injectable()
export class DeckScratch {
  make(): Promise<string> {
    return mkdtemp(join(tmpdir(), 'cubo-deck-'));
  }

  write(path: string, text: string): Promise<void> {
    return writeFile(path, text, 'utf8');
  }

  remove(path: string): Promise<void> {
    return rm(path, { recursive: true, force: true });
  }
}
