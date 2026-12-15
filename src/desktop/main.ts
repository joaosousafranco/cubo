import { homedir } from 'node:os';
import { join } from 'node:path';

import { app } from 'electron';

import {
  ElectronAppLifecycle,
  ElectronBrowser,
  ElectronDialog,
  ElectronTrayIcon,
} from './adapters/electron/ElectronAdapters';
import { ChildServerProcess } from './adapters/process/ChildServerProcess';
import { loginShellPath } from './adapters/process/LoginShellPath';
import { DesktopShell } from './application/DesktopShell';
import { trayLabels } from './application/TrayLabels';

/** The tray icon for this OS: a template image macOS tints for light and dark menu bars, a colour one elsewhere. */
function trayIconPath(root: string): string {
  return join(root, 'build', 'tray', process.platform === 'darwin' ? 'trayTemplate.png' : 'tray.png');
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
  const path = (await loginShellPath(process.platform, process.env)) ?? process.env['PATH'];
  const server = new ChildServerProcess({
    command: process.execPath,
    args: [join(root, 'dist', 'server', 'main.js'), '--no-open'],
    env: { ...process.env, ...(path ? { PATH: path } : {}), ELECTRON_RUN_AS_NODE: '1' },
    cwd: homedir(),
  });

  new DesktopShell({
    server,
    app: lifecycle,
    tray: new ElectronTrayIcon(trayIconPath(root)),
    browser: new ElectronBrowser(),
    dialog: new ElectronDialog(),
    labels: trayLabels(app.getLocale()),
    after: (ms, action) => {
      const timer = setTimeout(action, ms);
      return () => clearTimeout(timer);
    },
  }).start();
}

void main();
