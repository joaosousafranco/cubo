import { Injectable } from '@nestjs/common';

import { PathToolFinder } from './PathToolFinder';

/** The `PATH` on Linux, then `/usr/local/bin` and the folder Homebrew uses there. */
@Injectable()
export class LinuxToolFinder extends PathToolFinder {
  override readonly platform: NodeJS.Platform = 'linux';
  protected pathEntries(): readonly string[] {
    return (this.env.PATH ?? '').split(':');
  }

  protected extraFolders(): readonly string[] {
    return ['/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin'];
  }

  protected fileNames(command: string): readonly string[] {
    return [command];
  }
}
