import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DetachedProcesses } from '../detached-processes/DetachedProcesses';

/** A command to start: the program and its arguments. */
export type SystemCommand = { readonly command: string; readonly args: string[] };

/** Opens an address in this computer's browser. */
@Injectable()
export class BrowserLauncher {
  protected readonly platform: NodeJS.Platform = process.platform;

  constructor(private readonly processes: DetachedProcesses) {}

  open(url: string): void {
    const { command, args } = this.command(url);
    this.processes.start(command, args);
  }

  /** The command that opens an address, or a file, in this computer's program for it. */
  command(target: string): SystemCommand {
    if (this.platform === 'darwin') return { command: 'open', args: [target] };
    if (this.platform === 'win32') {
      return { command: 'cmd', args: ['/c', 'start', '""', target.replaceAll('&', '^&')] };
    }
    return { command: 'xdg-open', args: [target] };
  }
}
