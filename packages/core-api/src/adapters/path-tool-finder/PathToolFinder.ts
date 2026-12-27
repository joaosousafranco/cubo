import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import { posix } from 'node:path';

import type { ProgramEnvironmentVariables } from '../../domain/models/ProgramEnvironment';
import type { ToolFinder, ToolPresence } from '../../domain/ports/ToolFinder';

/** What looking at one place finds: a file the office may run, nothing there, or a place it could not look at. */
export type Probe = 'file' | 'absent' | 'unreadable';

/**
 * Looks for a command on the `PATH` the way the system does, without running it. A relative or empty `PATH` entry is
 * skipped: it would mean the folder the office was started in. Each system gives its own folders to add, because a tray
 * app started from the desktop often has a shorter `PATH` than a terminal, and its own rules for a command's file name.
 */
export abstract class PathToolFinder implements ToolFinder {
  abstract readonly platform: NodeJS.Platform;
  protected readonly env: ProgramEnvironmentVariables = process.env;
  /** The system's rules for a path: its separators, and what is absolute. */
  protected readonly paths: typeof posix = posix;

  /** The entries of the `PATH`, as the environment gives them. */
  protected abstract pathEntries(): readonly string[];

  /** The folders to look in after the `PATH`'s own: where the system's package managers put what they install. */
  protected abstract extraFolders(): readonly string[];

  /** The names a command may have as a file in a folder. */
  protected abstract fileNames(command: string): readonly string[];

  async find(commands: readonly string[]): Promise<ReadonlyMap<string, ToolPresence>> {
    const presence = new Map<string, ToolPresence>();
    for (const command of commands) {
      const [path, unreadable] = await this.search(command);
      presence.set(command, path ? 'found' : unreadable ? 'unreadable' : 'missing');
    }
    return presence;
  }

  /** The package managers here install into folders that are looked in already. */
  async refresh(): Promise<void> {}

  async locate(command: string): Promise<string | undefined> {
    return (await this.search(command))[0];
  }

  /** Looks at an absolute path: a file there, and one the user may run (on Windows, as `access` sees it, any file). */
  protected async probe(path: string): Promise<Probe> {
    try {
      if (!(await stat(path)).isFile()) return 'absent';
    } catch (error) {
      return this.unseen(error);
    }
    try {
      await access(path, constants.X_OK);
      return 'file';
    } catch {
      return 'absent';
    }
  }

  /** A path that is not there is absent; anything else that stopped the office looking is unreadable. */
  protected unseen(error: unknown): Probe {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'absent' : 'unreadable';
  }

  /** The first file that holds the command, and whether a place that could have held it could not be read. */
  private async search(command: string): Promise<readonly [string | undefined, boolean]> {
    let unreadable = false;
    for (const folder of this.folders()) {
      for (const name of this.fileNames(command)) {
        const path = this.paths.join(folder, name);
        const found = await this.probe(path);
        if (found === 'file') return [path, false];
        if (found === 'unreadable') unreadable = true;
      }
    }
    return [undefined, unreadable];
  }

  /** The absolute folders to look in, in order, once each. */
  private folders(): readonly string[] {
    const wanted = [...this.pathEntries(), ...this.extraFolders()];
    return [...new Set(wanted.filter((folder) => this.paths.isAbsolute(folder)))];
  }
}
