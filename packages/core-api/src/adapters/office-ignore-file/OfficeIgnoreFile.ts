import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

/** What `.cubo/.gitignore` keeps out: the office's scratch, and the ignore file itself. Apps stay project work. */
const OFFICE_SCRATCH = 'attachments/\nscripts/\n.gitignore\n';

/**
 * The ignore file in a checkout's `.cubo`. Earlier versions of the office wrote one of only `*`, which also hid the apps
 * there: an app built in such a checkout was never committed. That file is replaced with the scratch rules; an ignore
 * file of any other content is the repository's or the user's, and stays as it is.
 */
@Injectable()
export class OfficeIgnoreFile {
  /** Makes `.cubo` and writes the scratch rules there, unless it holds an ignore file of its own. */
  async ignoreScratch(folder: string): Promise<void> {
    const office = join(folder, '.cubo');
    await mkdir(office, { recursive: true }).catch(() => undefined);
    const current = await this.read(office);
    if (current === undefined || this.isOld(current)) await this.write(office);
  }

  /** Replaces an old ignore file of only `*`; writes none where there is none. */
  async replaceOld(folder: string): Promise<void> {
    const office = join(folder, '.cubo');
    const current = await this.read(office);
    if (current !== undefined && this.isOld(current)) await this.write(office);
  }

  /**
   * The ignore file's content, or undefined where there is none. A `.cubo` that is not a folder of its own, such as a link
   * the repository keeps, leads out of the checkout: it reads as holding an ignore file, so nothing is written through it.
   */
  private async read(office: string): Promise<string | undefined> {
    const isFolder = await lstat(office).then(
      (entry) => entry.isDirectory(),
      () => false,
    );
    if (!isFolder) return '';
    return readFile(join(office, '.gitignore'), 'utf8').catch(() => undefined);
  }

  private isOld(content: string): boolean {
    return content.trim() === '*';
  }

  private async write(office: string): Promise<void> {
    await writeFile(join(office, '.gitignore'), OFFICE_SCRATCH).catch(() => undefined);
  }
}
