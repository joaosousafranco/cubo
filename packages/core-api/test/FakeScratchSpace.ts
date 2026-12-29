import type { ScratchSpace } from '../src/domain/ports/ScratchSpace';

export class FakeScratchSpace implements ScratchSpace {
  readonly created: string[] = [];
  readonly removed: string[] = [];

  async create(kind: string): Promise<string> {
    const path = `/scratch/${kind}-${this.created.length + 1}`;
    this.created.push(path);
    return path;
  }

  async clear(): Promise<void> {}

  async remove(path: string): Promise<void> {
    this.removed.push(path);
  }
}
