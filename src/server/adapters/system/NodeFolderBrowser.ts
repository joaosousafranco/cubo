import { mkdir, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { accessSystemOf } from '#shared/kernel/FolderAccess';

import type {
  CreateFolderFailure,
  FolderBrowser,
  FolderListing,
  ListFolderFailure,
} from '../../application/ports/FolderBrowser';
import { FolderExistsFailure } from '../../domain/models/floor/failures/FolderExistsFailure';
import { FolderNotFoundFailure } from '../../domain/models/floor/failures/FolderNotFoundFailure';
import { FolderNotReadableFailure } from '../../domain/models/floor/failures/FolderNotReadableFailure';
import { FolderNotWritableFailure } from '../../domain/models/floor/failures/FolderNotWritableFailure';
import { InvalidFolderNameFailure } from '../../domain/models/floor/failures/InvalidFolderNameFailure';
import { isAccessRefused } from '../../domain/models/workspace/FolderAccessFailure';
import { codeOf as errorCode } from '../files/FolderSnapshot';

const DRIVE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The longest name most disks allow for one folder. */
const MAX_NAME_LENGTH = 255;

/** Characters no folder name may hold on Windows, macOS or Linux: separators, the ones Windows reserves, and control characters. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what the name must not hold.
const FORBIDDEN_IN_NAME = /[/\\:*?"<>|\u0000-\u001f]/;

const isValidName = (name: string) =>
  name.length > 0 && name.length <= MAX_NAME_LENGTH && name !== '.' && name !== '..' && !FORBIDDEN_IN_NAME.test(name);

const codeOf = (error: unknown) => (error instanceof Error && 'code' in error ? error.code : undefined);

export type FolderBrowserOptions = {
  readonly home?: string;
  readonly platform?: NodeJS.Platform;
  readonly exists?: (path: string) => Promise<boolean>;
  readonly makeFolder?: (path: string) => Promise<unknown>;
};

export const pathExists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

export class NodeFolderBrowser implements FolderBrowser {
  private readonly home: string;
  private readonly platform: NodeJS.Platform;
  private readonly exists: (path: string) => Promise<boolean>;
  private readonly makeFolder: (path: string) => Promise<unknown>;

  constructor(options: FolderBrowserOptions = {}) {
    this.home = options.home ?? homedir();
    this.platform = options.platform ?? process.platform;
    this.exists = options.exists ?? pathExists;
    this.makeFolder = options.makeFolder ?? mkdir;
  }

  async list(path?: string): Promise<Result<FolderListing, ListFolderFailure>> {
    const folder = resolve(path?.trim() || this.home);
    const listed = await readdir(folder, { withFileTypes: true }).then(
      (entries) => ({ entries }),
      (error: unknown) => ({ code: errorCode(error) }),
    );
    if ('code' in listed) {
      // A folder the person's account may not open is there: saying it is missing would send them looking elsewhere.
      if (isAccessRefused(listed.code))
        return Fail(new FolderNotReadableFailure(folder, accessSystemOf(this.platform)));
      return Fail(new FolderNotFoundFailure(folder));
    }
    const { entries } = listed;
    const folders = entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => ({ name: entry.name, path: join(folder, entry.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const parent = dirname(folder);
    return Ok({ path: folder, ...(parent === folder ? {} : { parent }), roots: await this.roots(), folders });
  }

  async create(path: string, name: string): Promise<Result<FolderListing, CreateFolderFailure>> {
    const wanted = name.trim();
    if (!isValidName(wanted)) return Fail(new InvalidFolderNameFailure(wanted));
    const folder = resolve(path);
    const target = join(folder, wanted);
    const refusal = await this.makeFolder(target).then(
      () => undefined,
      (error: unknown) => codeOf(error) ?? 'UNKNOWN',
    );
    if (refusal === 'EEXIST') return Fail(new FolderExistsFailure(target));
    if (refusal === 'ENOENT' || refusal === 'ENOTDIR') return Fail(new FolderNotFoundFailure(folder));
    if (refusal) return Fail(new FolderNotWritableFailure(folder));
    return this.list(target);
  }

  private async roots(): Promise<string[]> {
    if (this.platform !== 'win32') return ['/'];
    const drives = await Promise.all(
      [...DRIVE_LETTERS].map(async (letter) => {
        const drive = `${letter}:\\`;
        return (await this.exists(drive)) ? [drive] : [];
      }),
    );
    return drives.flat();
  }
}
