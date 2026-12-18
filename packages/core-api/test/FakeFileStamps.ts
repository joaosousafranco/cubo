import type { FileStamps } from '../src/domain/ports/FileStamps';

/** File stamps a test sets, by folder: what the office reads when it looks at files. */
export class FakeFileStamps implements FileStamps {
  listing = '';
  readonly looked: { readonly root: string; readonly paths: readonly string[] }[] = [];

  async stamps(root: string, paths: readonly string[]): Promise<string> {
    this.looked.push({ root, paths });
    return this.listing;
  }
}
