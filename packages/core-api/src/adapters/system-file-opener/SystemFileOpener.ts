import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import type { FileOpener } from '../../domain/ports/FileOpener';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { BrowserLauncher } from '../browser-launcher/BrowserLauncher';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DetachedProcesses } from '../detached-processes/DetachedProcesses';

/** Opens a workspace's file in this computer's program for it. Windows' Explorer takes a path as it is. */
@Injectable()
export class SystemFileOpener implements FileOpener {
  protected readonly platform: NodeJS.Platform = process.platform;

  constructor(
    private readonly launcher: BrowserLauncher,
    private readonly processes: DetachedProcesses,
  ) {}

  open(root: string, path: string): void {
    const file = join(root, path);
    const { command, args } =
      this.platform === 'win32'
        ? { command: 'explorer.exe', args: [file] }
        : this.launcher.command(file);
    this.processes.start(command, args);
  }
}
