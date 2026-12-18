import { mock } from '@jsfsi-core/ts-crossplatform';

import type { DetachedProcesses } from '../detached-processes/DetachedProcesses';
import { BrowserLauncher } from './BrowserLauncher';

const URL = 'http://127.0.0.1:4517/?token=abc&x=1';

const launcherOn = (
  platform: NodeJS.Platform,
  processes = mock<DetachedProcesses>({ start: vi.fn() }),
) =>
  new (class extends BrowserLauncher {
    protected override readonly platform = platform;
  })(processes);

describe('BrowserLauncher', () => {
  describe('happy path', () => {
    it.each([
      ['darwin', { command: 'open', args: [URL] }],
      [
        'win32',
        { command: 'cmd', args: ['/c', 'start', '""', 'http://127.0.0.1:4517/?token=abc^&x=1'] },
      ],
      ['linux', { command: 'xdg-open', args: [URL] }],
    ] as const)('opens the browser on %s', (platform, expected) => {
      // Arrange
      const launcher = launcherOn(platform);

      // Act
      const command = launcher.command(URL);

      // Assert
      expect(command).toEqual(expected);
    });

    it('starts the opener on its own', () => {
      // Arrange
      const start = vi.fn();
      const launcher = launcherOn('linux', mock<DetachedProcesses>({ start }));

      // Act
      launcher.open(URL);

      // Assert
      expect(start.mock.calls).toEqual([['xdg-open', [URL]]]);
    });

    it('opens on the system it runs on when given nothing', () => {
      // Arrange
      const launcher = new BrowserLauncher(mock<DetachedProcesses>({ start: vi.fn() }));

      // Act
      const { args } = launcher.command(URL);

      // Assert
      expect(args.at(-1)).toBe(
        process.platform === 'win32' ? 'http://127.0.0.1:4517/?token=abc^&x=1' : URL,
      );
    });
  });
});
