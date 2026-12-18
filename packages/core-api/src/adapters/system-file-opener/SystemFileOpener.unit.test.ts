import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import { BrowserLauncher } from '../browser-launcher/BrowserLauncher';
import type { DetachedProcesses } from '../detached-processes/DetachedProcesses';
import { SystemFileOpener } from './SystemFileOpener';

describe('SystemFileOpener', () => {
  describe('happy path', () => {
    it.each([
      ['linux', 'xdg-open'],
      ['win32', 'explorer.exe'],
    ] as const)('opens a workspace file in its program on %s', (platform, command) => {
      // Arrange
      const start = vi.fn();
      const processes = mock<DetachedProcesses>({ start });
      const launcher = new (class extends BrowserLauncher {
        protected override readonly platform = platform;
      })(processes);
      const opener = new (class extends SystemFileOpener {
        protected override readonly platform = platform;
      })(launcher, processes);

      // Act
      opener.open('/work', 'src/app.ts');

      // Assert
      expect(start.mock.calls).toEqual([[command, [join('/work', 'src/app.ts')]]]);
    });

    it('opens on the system it runs on when given nothing', () => {
      // Arrange
      const start = vi.fn();
      const processes = mock<DetachedProcesses>({ start });
      const opener = new SystemFileOpener(new BrowserLauncher(processes), processes);

      // Act
      opener.open('/work', 'a.ts');

      // Assert
      expect(start.mock.calls[0]?.[1]).toContain(join('/work', 'a.ts'));
    });
  });
});
