import { Injectable } from '@nestjs/common';

import { LinuxToolFinder } from './LinuxToolFinder';

/** The `PATH` on macOS, then Homebrew's two folders: an app opened from the Dock starts with a short `PATH`. */
@Injectable()
export class MacToolFinder extends LinuxToolFinder {
  override readonly platform: NodeJS.Platform = 'darwin';

  protected override extraFolders(): readonly string[] {
    return ['/opt/homebrew/bin', '/usr/local/bin'];
  }
}
