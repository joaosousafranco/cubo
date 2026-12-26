import { posix, win32 } from 'node:path';

import { Injectable } from '@nestjs/common';

import type { ProgramEnvironmentVariables } from './ProgramEnvironment';

/**
 * THE RULE FOR RUNNING A FOUND PROGRAM: the office runs a program it found, to read its version, only when its real path
 * (links resolved) is inside one of these install folders for the system it runs on. Any other program is shown as
 * installed, version unknown, and is never run. This is the one place the decision lives: to change it, change this list.
 *
 * A folder starting with `%` is read from that environment variable (Windows); when the variable is not set, the folder
 * is left out, never guessed.
 */
export const TRUSTED_TOOL_ROOTS: Readonly<Record<'darwin' | 'linux' | 'win32', readonly string[]>> =
  {
    darwin: [
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
      '/usr/local/bin',
      '/usr/local/Cellar',
      '/opt/homebrew',
      '/Library/Apple',
      '/Applications',
    ],
    linux: [
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
      '/usr/local/bin',
      '/snap/bin',
      '/usr/lib',
      '/opt',
    ],
    win32: [
      '%ProgramFiles%',
      '%ProgramFiles(x86)%',
      '%SystemRoot%\\System32',
      '%LocalAppData%\\Microsoft\\WinGet\\Links',
      '%LocalAppData%\\Microsoft\\WindowsApps',
    ],
  };

/** Decides, from folders alone, whether a real path is in a trusted install folder and outside the office's own. */
@Injectable()
export class TrustedToolFolders {
  /** The trusted folders of a system, with the variables of Windows read from the environment. */
  roots(platform: NodeJS.Platform, env: ProgramEnvironmentVariables): readonly string[] {
    const listed =
      TRUSTED_TOOL_ROOTS[platform === 'darwin' || platform === 'win32' ? platform : 'linux'];
    return listed.flatMap((root) => {
      const variable = /^%([^%]+)%(.*)$/.exec(root);
      if (!variable) return [root];
      const key = Object.keys(env).find(
        (each) => each.toLowerCase() === variable[1]!.toLowerCase(),
      );
      const base = key ? env[key] : undefined;
      return base ? [`${base}${variable[2]}`] : [];
    });
  }

  /** Whether the real path is inside a trusted folder and inside none of the office's own (its data and its floors). */
  trusts(
    platform: NodeJS.Platform,
    realPath: string,
    trusted: readonly string[],
    office: readonly string[],
  ): boolean {
    return (
      trusted.some((root) => this.inside(platform, root, realPath)) &&
      !office.some((root) => this.inside(platform, root, realPath))
    );
  }

  private inside(platform: NodeJS.Platform, folder: string, path: string): boolean {
    const paths = platform === 'win32' ? win32 : posix;
    const caseless = platform === 'win32' || platform === 'darwin';
    const fold = (text: string) => (caseless ? text.toLowerCase() : text);
    const relation = paths.relative(fold(paths.resolve(folder)), fold(paths.resolve(path)));
    // A folder named `..bin` is inside; only a real parent step (`..`, `..<separator>`) leaves the folder.
    const leaves = relation === '..' || relation.startsWith(`..${paths.sep}`);
    return relation !== '' && !leaves && !paths.isAbsolute(relation);
  }
}
