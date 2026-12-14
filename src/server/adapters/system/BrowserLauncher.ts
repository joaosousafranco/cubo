import { join } from 'node:path';

import { spawn as crossSpawn } from 'cross-spawn';

import type { FileOpener } from '../../domain/ports/FileOpener';

type Spawn = (
  command: string,
  args: readonly string[],
  options: { detached: boolean; stdio: 'ignore' },
) => {
  on(event: 'error', listener: () => void): unknown;
  unref(): void;
};

export function browserCommand(url: string, platform: NodeJS.Platform): { command: string; args: string[] } {
  if (platform === 'darwin') return { command: 'open', args: [url] };
  if (platform === 'win32') return { command: 'cmd', args: ['/c', 'start', '""', url.replaceAll('&', '^&')] };
  return { command: 'xdg-open', args: [url] };
}

/** The command that opens a file in this computer's program for it. Windows' Explorer takes a path as it is. */
export function fileCommand(path: string, platform: NodeJS.Platform): { command: string; args: string[] } {
  return platform === 'win32' ? { command: 'explorer.exe', args: [path] } : browserCommand(path, platform);
}

export function openBrowser(
  url: string,
  platform: NodeJS.Platform = process.platform,
  spawn: Spawn = crossSpawn,
): void {
  const { command, args } = browserCommand(url, platform);
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => undefined);
  child.unref();
}

/** Opens a workspace's file in this computer's program for it. */
export class SystemFileOpener implements FileOpener {
  constructor(
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly spawn: Spawn = crossSpawn,
  ) {}

  open(root: string, path: string): void {
    const { command, args } = fileCommand(join(root, path), this.platform);
    const child = this.spawn(command, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => undefined);
    child.unref();
  }
}
