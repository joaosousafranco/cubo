/** The texts the desktop app shows outside the browser: its tray menu and its error messages. */
export type TrayLabels = {
  readonly tooltip: string;
  readonly open: string;
  readonly quit: string;
  readonly couldNotStart: string;
  readonly stopped: string;
  readonly endedSilently: (code: string) => string;
};
