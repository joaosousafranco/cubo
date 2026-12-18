import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { app } from 'electron';
import { ChildServerProcess } from './adapters/child-server-process/ChildServerProcess';
import {
  ElectronAppLifecycle,
  ElectronBrowser,
  ElectronDialog,
  ElectronTrayIcon,
} from './adapters/electron-adapters/ElectronAdapters';
import { LoginShellPath } from './adapters/login-shell-path/LoginShellPath';
import { DesktopShell } from './domain/services/desktop-shell/DesktopShell';
import { TrayLanguage } from './domain/services/tray-language/TrayLanguage';

/** The office's server: the core API package's built entry, wherever the package manager or the packaged app put it. */
function serverMain(): string {
  return join(dirname(require.resolve('@cubo/core-api/package.json')), 'dist', 'src', 'main.js');
}

/** The tray icon for this OS: a template image macOS tints for light and dark menu bars, a colour one elsewhere. */
function trayIconPath(root: string): string {
  return join(
    root,
    'build',
    'tray',
    process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png',
  );
}

async function main(): Promise<void> {
  // A second start quits at once, before the slow work below; the running app opens the office instead.
  const lifecycle = new ElectronAppLifecycle();
  if (!lifecycle.claimSingleInstance()) {
    app.quit();
    return;
  }

  // The app lives in the tray only: no Dock icon, and no window to close.
  app.dock?.hide();
  app.on('window-all-closed', () => undefined);
  await app.whenReady();

  const root = app.getAppPath();
  const path =
    (await new LoginShellPath().find(process.platform, process.env)) ?? process.env['PATH'];
  const server = new ChildServerProcess({
    command: process.execPath,
    args: [serverMain(), '--no-open'],
    env: { ...process.env, ...(path ? { PATH: path } : {}), ELECTRON_RUN_AS_NODE: '1' },
    cwd: homedir(),
  });

  new DesktopShell({
    server,
    app: lifecycle,
    tray: new ElectronTrayIcon(trayIconPath(root)),
    browser: new ElectronBrowser(),
    dialog: new ElectronDialog(),
    labels: new TrayLanguage().labelsFor(app.getLocale()),
    after: (ms, action) => {
      const timer = setTimeout(action, ms);
      return () => clearTimeout(timer);
    },
  }).start();
}

void main();
