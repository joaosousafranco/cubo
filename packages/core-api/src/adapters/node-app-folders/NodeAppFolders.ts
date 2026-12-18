import { readFile, stat } from 'node:fs/promises';
import { basename, isAbsolute, join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { AppFolderFailure } from '../../domain/models/AppFolderFailure';
import type { AppFolders } from '../../domain/ports/AppFolders';

/** Reads an app's folder on disk; only files right inside it, never above it. */
@Injectable()
export class NodeAppFolders implements AppFolders {
  async read(
    folder: string,
    file: string,
    maxBytes: number,
  ): Promise<Result<string, AppFolderFailure>> {
    if (!isAbsolute(folder))
      return Fail(new AppFolderFailure('Give the app’s folder as a full path.'));
    if (basename(file) !== file) return Fail(new AppFolderFailure(`${file} is not a file name.`));
    const path = join(folder, file);
    try {
      const info = await stat(path);
      if (!info.isFile()) return Fail(new AppFolderFailure(`${file} is not a file in ${folder}.`));
      if (info.size > maxBytes)
        return Fail(new AppFolderFailure(`${file} is larger than ${maxBytes} bytes.`));
      return Ok(await readFile(path, 'utf8'));
    } catch {
      return Fail(new AppFolderFailure(`There is no ${file} in ${folder}.`));
    }
  }
}
