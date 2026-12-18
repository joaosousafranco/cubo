import { mkdir, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderAccess } from '@cubo/contract/kernel/FolderAccess';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessRefusalCheck } from '../../domain/models/AccessRefusalCheck';
import { FolderExistsFailure } from '../../domain/models/FolderExistsFailure';
import { FolderNotFoundFailure } from '../../domain/models/FolderNotFoundFailure';
import { FolderNotReadableFailure } from '../../domain/models/FolderNotReadableFailure';
import { FolderNotWritableFailure } from '../../domain/models/FolderNotWritableFailure';
import { InvalidFolderNameFailure } from '../../domain/models/InvalidFolderNameFailure';
import type {
  CreateFolderFailure,
  FolderBrowser,
  FolderListing,
  ListFolderFailure,
} from '../../domain/ports/FolderBrowser';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';

const DRIVE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The longest name most disks allow for one folder. */
const MAX_NAME_LENGTH = 255;

/** Characters no folder name may hold on Windows, macOS or Linux: separators, the ones Windows reserves, and control characters. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what the name must not hold.
const FORBIDDEN_IN_NAME = /[/\\:*?"<>|\u0000-\u001f]/;

/** Lists and makes folders on this computer's disk, for the person choosing a floor's folder. */
@Injectable()
export class NodeFolderBrowser implements FolderBrowser {
  protected readonly home: string = homedir();
  protected readonly platform: NodeJS.Platform = process.platform;

  constructor(
    private readonly errors: FileSystemErrors,
    private readonly accessRefusalCheck: AccessRefusalCheck,
    private readonly folderAccess: FolderAccess,
  ) {}

  async list(path?: string): Promise<Result<FolderListing, ListFolderFailure>> {
    const folder = resolve(path?.trim() || this.home);
    const listed = await readdir(folder, { withFileTypes: true }).then(
      (entries) => ({ entries }),
      (error: unknown) => ({ code: this.errors.codeOf(error) }),
    );
    if ('code' in listed) {
      // A folder the person's account may not open is there: saying it is missing would send them looking elsewhere.
      if (this.accessRefusalCheck.isAccessRefused(listed.code)) {
        const system = this.folderAccess.accessSystemOf(this.platform);
        return Fail(
          new FolderNotReadableFailure(
            folder,
            system,
            this.folderAccess.accessFixFor(system, [folder]),
          ),
        );
      }
      return Fail(new FolderNotFoundFailure(folder));
    }
    const { entries } = listed;
    const folders = entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => ({ name: entry.name, path: join(folder, entry.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const parent = dirname(folder);
    return Ok({
      path: folder,
      ...(parent === folder ? {} : { parent }),
      roots: await this.roots(),
      folders,
    });
  }

  async create(path: string, name: string): Promise<Result<FolderListing, CreateFolderFailure>> {
    const wanted = name.trim();
    if (!this.isValidName(wanted)) return Fail(new InvalidFolderNameFailure(wanted));
    const folder = resolve(path);
    const target = join(folder, wanted);
    const refusal = await this.makeFolder(target).then(
      () => undefined,
      (error: unknown) => this.errors.codeOf(error) || 'UNKNOWN',
    );
    if (refusal === 'EEXIST') return Fail(new FolderExistsFailure(target));
    if (refusal === 'ENOENT' || refusal === 'ENOTDIR')
      return Fail(new FolderNotFoundFailure(folder));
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

  /** Whether a path is there. */
  protected exists(path: string): Promise<boolean> {
    return stat(path).then(
      () => true,
      () => false,
    );
  }

  protected makeFolder(path: string): Promise<unknown> {
    return mkdir(path);
  }

  private isValidName(name: string): boolean {
    return (
      name.length > 0 &&
      name.length <= MAX_NAME_LENGTH &&
      name !== '.' &&
      name !== '..' &&
      !FORBIDDEN_IN_NAME.test(name)
    );
  }
}
