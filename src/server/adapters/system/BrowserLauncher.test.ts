import { join } from 'node:path';

import { browserCommand, openBrowser, SystemFileOpener } from './BrowserLauncher';

const URL = 'http://127.0.0.1:4517/?token=abc&x=1';

describe('browserCommand', () => {
  it.each([
    ['darwin', { command: 'open', args: [URL] }],
    ['win32', { command: 'cmd', args: ['/c', 'start', '""', 'http://127.0.0.1:4517/?token=abc^&x=1'] }],
    ['linux', { command: 'xdg-open', args: [URL] }],
  ] as const)('opens the browser on %s', (platform, expected) => {
    // Act
    const command = browserCommand(URL, platform);

    // Assert
    expect(command).toEqual(expected);
  });
});

describe('openBrowser', () => {
  it('starts the opener detached and ignores its failures', () => {
    // Arrange
    const calls: unknown[] = [];
    const child = { on: vi.fn((_event: 'error', listener: () => void) => listener()), unref: vi.fn() };
    const spawn = (command: string, args: readonly string[], options: object) => {
      calls.push({ command, args, options });
      return child;
    };

    // Act
    openBrowser(URL, 'linux', spawn);

    // Assert
    expect({ calls, unref: child.unref.mock.calls.length }).toEqual({
      calls: [{ command: 'xdg-open', args: [URL], options: { detached: true, stdio: 'ignore' } }],
      unref: 1,
    });
  });
});

describe('SystemFileOpener', () => {
  it.each([
    ['linux', 'xdg-open', join('/work', 'src/app.ts')],
    ['win32', 'explorer.exe', join('/work', 'src/app.ts')],
  ] as const)('opens a workspace file in its program on %s', (platform, command, path) => {
    // Arrange
    const calls: unknown[] = [];
    const child = { on: vi.fn((_event: 'error', listener: () => void) => listener()), unref: vi.fn() };

    // Act
    new SystemFileOpener(platform, (name, args) => {
      calls.push({ name, args });
      return child;
    }).open('/work', 'src/app.ts');

    // Assert
    expect({ calls, unref: child.unref.mock.calls.length }).toEqual({
      calls: [{ name: command, args: [path] }],
      unref: 1,
    });
  });
});
