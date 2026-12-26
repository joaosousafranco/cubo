import { win32 } from 'node:path';

import { Injectable } from '@nestjs/common';

import { PathToolFinder } from './PathToolFinder';

const DEFAULT_EXTENSIONS = '.COM;.EXE;.BAT;.CMD';

/** The `PATH` on Windows, where a command is a file with one of the extensions in `PATHEXT`. */
@Injectable()
export class WindowsToolFinder extends PathToolFinder {
  override readonly platform: NodeJS.Platform = 'win32';
  protected override readonly paths: typeof win32 = win32;

  protected pathEntries(): readonly string[] {
    return (this.variable('PATH') ?? '').split(';');
  }

  protected extraFolders(): readonly string[] {
    return [];
  }

  /** The command with each extension, and as written only when it already ends in one. */
  protected fileNames(command: string): readonly string[] {
    const extensions = (this.variable('PATHEXT') ?? DEFAULT_EXTENSIONS)
      .split(';')
      .filter((extension) => extension.length > 0);
    const written = extensions.some((extension) =>
      command.toLowerCase().endsWith(extension.toLowerCase()),
    );
    return [
      ...(written ? [command] : []),
      ...extensions.map((extension) => `${command}${extension}`),
    ];
  }

  /** A variable whatever the case of its name: `Path` and `PATH` are the same one on Windows. */
  private variable(name: string): string | undefined {
    const key = Object.keys(this.env).find((each) => each.toLowerCase() === name.toLowerCase());
    return key ? this.env[key] : undefined;
  }
}
