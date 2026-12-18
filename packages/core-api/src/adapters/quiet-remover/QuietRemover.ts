import { rm } from 'node:fs/promises';

import { Injectable } from '@nestjs/common';

/**
 * Deletes a folder and all in it, trying again for a while when something still writes there (a browser's helper
 * processes, after the browser itself has ended); it never fails, since what is left is only clutter.
 */
@Injectable()
export class QuietRemover {
  remove(path: string): Promise<void> {
    return rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(
      () => undefined,
    );
  }
}
