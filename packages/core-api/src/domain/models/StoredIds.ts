import { Injectable } from '@nestjs/common';

import type { TaskPlace } from './TaskPlace';

/** Letters, digits, `_` and `-`: a name every file system takes as one file or folder, with nothing to climb out by. */
const SAFE_ID = /^[\w-]+$/;

/** The ids the office keeps files and folders under, and whether one is safe to use as a file or folder name. */
@Injectable()
export class StoredIds {
  /** Whether the id is safe as a single file or folder name. */
  isSafe(id: string): boolean {
    return SAFE_ID.test(id);
  }

  /** Whether both the floor and the task of a place are safe as folder names. */
  isSafePlace(place: TaskPlace): boolean {
    return this.isSafe(place.floorId) && this.isSafe(place.taskId);
  }
}
