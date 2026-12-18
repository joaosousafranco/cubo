import { app, dialog, Menu, nativeImage, shell, Tray } from 'electron';

import type { AppLifecycle } from '../../domain/ports/AppLifecycle';
import type { Browser } from '../../domain/ports/Browser';
import type { Dialog } from '../../domain/ports/Dialog';
import type { TrayIcon, TrayItem } from '../../domain/ports/TrayIcon';

/** The tray icon. Kept here so that it is not collected while the app runs. */
export class ElectronTrayIcon implements TrayIcon {
  private tray: Tray | undefined;

  constructor(private readonly iconPath: string) {}

  show(tooltip: string, items: readonly TrayItem[]): void {
    this.tray = new Tray(nativeImage.createFromPath(this.iconPath));
    this.tray.setToolTip(tooltip);
    this.tray.setContextMenu(
      Menu.buildFromTemplate(items.map(({ label, action }) => ({ label, click: action }))),
    );
    // Windows opens a tray icon's menu on a right click only: a double click does what the first item does.
    const first = items[0];
    if (first) this.tray.on('double-click', first.action);
  }
}

export class ElectronBrowser implements Browser {
  open(url: string): void {
    void shell.openExternal(url).catch(() => undefined);
  }
}

export class ElectronDialog implements Dialog {
  error(title: string, message: string): void {
    dialog.showErrorBox(title, message);
  }
}

export class ElectronAppLifecycle implements AppLifecycle {
  /** Safe to call again: the app claims it before anything slow, and the shell checks it holds it. */
  claimSingleInstance(): boolean {
    return app.hasSingleInstanceLock() || app.requestSingleInstanceLock();
  }

  onSecondInstance(listener: () => void): void {
    app.on('second-instance', listener);
  }

  quit(): void {
    app.quit();
  }
}
