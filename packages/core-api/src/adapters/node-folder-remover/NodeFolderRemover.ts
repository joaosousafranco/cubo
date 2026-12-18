import { lstat, rm } from 'node:fs/promises';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { StorageFailure } from '../../domain/models/StorageFailure';
import type { FolderRemover } from '../../domain/ports/System';

/** Deletes folders from this computer's disk; it never follows a link (a symbolic link, or a junction on Windows). */
@Injectable()
export class NodeFolderRemover implements FolderRemover {
  async isLink(path: string): Promise<boolean> {
    try {
      return (await lstat(path)).isSymbolicLink();
    } catch {
      return false;
    }
  }

  async remove(path: string): Promise<Result<void, StorageFailure>> {
    try {
      await rm(path, { recursive: true, force: true, maxRetries: 3 });
      return Ok(undefined);
    } catch (error) {
      return Fail(new StorageFailure(error));
    }
  }
}
