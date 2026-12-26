import type { TrayLabels } from '../../models/TrayLabels';
import type { AppLifecycle } from '../../ports/AppLifecycle';
import type { Browser } from '../../ports/Browser';
import type { Dialog } from '../../ports/Dialog';
import type { ServerProcess } from '../../ports/ServerProcess';
import type { Timer } from '../../ports/Timer';
import type { TrayIcon } from '../../ports/TrayIcon';

/** How long the server has to stop cleanly before it is ended. */
export const STOP_TIMEOUT_MS = 5000;

/** How many of the server's last error lines the user sees when it ends by itself. */
const KEPT_ERROR_LINES = 20;

/** The line the server prints once it listens, with the address of the office and its access token. */
const RUNNING_AT = /Cubo is running at (\S+)/;

/** What the browser is given to open: only a web address, whatever the channel carried. */
const WEB_ADDRESS = /^https?:\/\//;

export type DesktopShellDependencies = {
  readonly server: ServerProcess;
  readonly app: AppLifecycle;
  readonly tray: TrayIcon;
  readonly browser: Browser;
  readonly dialog: Dialog;
  readonly labels: TrayLabels;
  readonly after: Timer;
};

/**
 * The desktop app: a tray icon that runs the office's server for as long as the app runs, and opens the office in the
 * user's browser. It never opens a window of its own.
 */
export class DesktopShell {
  private url: string | undefined;
  private readonly errors: string[] = [];
  private ended = false;
  private stopping = false;
  private cancelKill: (() => void) | undefined;

  constructor(private readonly deps: DesktopShellDependencies) {}

  start(): void {
    const { app, tray, server, labels } = this.deps;
    if (!app.claimSingleInstance()) {
      app.quit();
      return;
    }
    app.onSecondInstance(() => this.open());
    tray.show(labels.tooltip, [
      { label: labels.open, action: () => this.open() },
      { label: labels.quit, action: () => this.quit() },
    ]);
    server.start({
      output: (line) => this.heard(line),
      error: (line) => this.complained(line),
      exited: (code) => this.exited(code),
      consoleLink: (url) => this.opened(url),
    });
  }

  /** The link the server printed is good for the first opening; every later one asks the server for a fresh link. */
  private open(): void {
    if (this.url) this.deps.server.requestConsoleLink();
  }

  /** Opens a link the server made, when it is a web address. */
  private opened(url: string): void {
    if (WEB_ADDRESS.test(url)) this.deps.browser.open(url);
  }

  private quit(): void {
    if (this.ended) {
      this.deps.app.quit();
      return;
    }
    if (this.stopping) return;
    this.stopping = true;
    this.deps.server.stop();
    this.cancelKill = this.deps.after(STOP_TIMEOUT_MS, () => this.deps.server.kill());
  }

  private heard(line: string): void {
    const [, url] = RUNNING_AT.exec(line) ?? [];
    if (!url || this.url) return;
    this.url = url;
    this.opened(url);
  }

  private complained(line: string): void {
    this.errors.push(line);
    if (this.errors.length > KEPT_ERROR_LINES) this.errors.shift();
  }

  private exited(code: number | null): void {
    this.ended = true;
    this.cancelKill?.();
    if (!this.stopping) {
      const { labels } = this.deps;
      const message = this.errors.length
        ? this.errors.join('\n')
        : labels.endedSilently(String(code ?? 'none'));
      this.deps.dialog.error(this.url ? labels.stopped : labels.couldNotStart, message);
    }
    this.deps.app.quit();
  }
}
