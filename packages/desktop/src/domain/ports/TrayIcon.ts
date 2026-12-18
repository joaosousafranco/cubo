export type TrayItem = { readonly label: string; readonly action: () => void };

/** The app's icon in the system tray, with its menu. */
export interface TrayIcon {
  show(tooltip: string, items: readonly TrayItem[]): void;
}
