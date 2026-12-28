import type { HostPlatform } from '../src/domain/ports/HostPlatform';

/** A system that is not Windows, unless a test says otherwise. */
export class FakeHostPlatform implements HostPlatform {
  windows = false;

  isWindows(): boolean {
    return this.windows;
  }

  isMac(): boolean {
    return false;
  }
}
