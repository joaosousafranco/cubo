import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { ScratchSpace } from '../../domain/ports/ScratchSpace';

/** Scratch folders under the office's data folder; a leftover one does no harm, so removing never fails. */
export class NodeScratchSpace implements ScratchSpace {
  constructor(private readonly root: string) {}

  async create(kind: string): Promise<string> {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    return mkdtemp(join(this.root, `${kind}-`));
  }

  async remove(path: string): Promise<void> {
    await rm(path, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}
