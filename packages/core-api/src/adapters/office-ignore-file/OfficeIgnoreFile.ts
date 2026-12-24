import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GitCommand } from '../git-command/GitCommand';

/** What `.cubo/.gitignore` keeps out: the office's scratch, and the ignore file itself. Apps stay project work. */
const OFFICE_SCRATCH = 'attachments/\nscripts/\nproposals/\n.gitignore\n';

/** Where the ignore file is, from the checkout. */
const IGNORE_FILE = '.cubo/.gitignore';

/**
 * The ignore file in a checkout's `.cubo`. Earlier versions of the office wrote one of only `*`, which also hid the apps
 * there: an app built in such a checkout was never committed. That file is replaced with the scratch rules, unless the
 * repository tracks it, which makes it the repository's choice. An ignore file of any other content, or one that is not
 * a regular file of its own (a link, broken or not), is the repository's or the user's, and stays as it is.
 */
@Injectable()
export class OfficeIgnoreFile {
  constructor(private readonly git: GitCommand) {}

  /** Makes `.cubo` and writes the scratch rules there, unless it holds an ignore file of its own. */
  async ignoreScratch(folder: string): Promise<void> {
    const office = join(folder, '.cubo');
    await mkdir(office, { recursive: true }).catch(() => undefined);
    const current = await this.read(office);
    if (current === undefined) await this.write(join(office, '.gitignore'));
    else await this.replaceIfOld(folder, office, current);
  }

  /** Replaces an old ignore file of only `*`; writes none where there is none. */
  async replaceOld(folder: string): Promise<void> {
    const office = join(folder, '.cubo');
    const current = await this.read(office);
    if (current !== undefined) await this.replaceIfOld(folder, office, current);
  }

  private async replaceIfOld(folder: string, office: string, current: string): Promise<void> {
    if (current.trim() !== '*') return;
    const [, untracked] = await this.git.run(folder, [
      'ls-files',
      '--error-unmatch',
      '--',
      IGNORE_FILE,
    ]);
    if (untracked) await this.replace(office);
  }

  /**
   * The ignore file's content, or undefined where there is none. A `.cubo` or an ignore file that is not a folder or a
   * file of its own, such as a link the repository keeps, may lead out of the checkout: it reads as an ignore file of
   * the repository's, so nothing is written through it. One that cannot be read is left alone the same way.
   */
  private async read(office: string): Promise<string | undefined> {
    const isFolder = await lstat(office).then(
      (entry) => entry.isDirectory(),
      () => false,
    );
    if (!isFolder) return '';
    const file = join(office, '.gitignore');
    const entry = await lstat(file).catch(() => undefined);
    if (!entry) return undefined;
    if (!entry.isFile()) return '';
    return readFile(file, 'utf8').catch(() => '');
  }

  /**
   * Puts a new file of the scratch rules in place of the old one: written beside it, then renamed over it, so the old
   * file is never written into, nor left half written. A file that cannot be written leaves the old one as it is.
   */
  private async replace(office: string): Promise<void> {
    const temporary = join(office, `.gitignore.${randomUUID()}.tmp`);
    if (!(await this.write(temporary))) return;
    // A rename git or the user beat to it fails: the temporary file goes either way.
    await Promise.allSettled([rename(temporary, join(office, '.gitignore'))]);
    await rm(temporary, { force: true });
  }

  /** Writes the scratch rules to a new file: `wx` never follows a link that appeared in the meantime. */
  private async write(file: string): Promise<boolean> {
    return writeFile(file, OFFICE_SCRATCH, { flag: 'wx' }).then(
      () => true,
      () => false,
    );
  }
}
