import { Injectable } from '@nestjs/common';
import type { HostPlatform } from '../../domain/ports/HostPlatform';

/** The system this process runs on, as Node names it. */
@Injectable()
export class NodeHostPlatform implements HostPlatform {
  isWindows(): boolean {
    return process.platform === 'win32';
  }

  isMac(): boolean {
    return process.platform === 'darwin';
  }
}
