import { Injectable } from '@nestjs/common';
import { spawn } from 'cross-spawn';

/** Programs started on their own, such as the browser or a file's program: the office neither waits for them nor minds them failing. */
@Injectable()
export class DetachedProcesses {
  start(command: string, args: readonly string[]): void {
    const child = this.spawn(command, args);
    child.on('error', () => undefined);
    child.unref();
  }

  protected spawn(
    command: string,
    args: readonly string[],
  ): { on(event: 'error', listener: () => void): unknown; unref(): void } {
    return spawn(command, [...args], { detached: true, stdio: 'ignore' });
  }
}
