/** The texts the desktop app shows outside the browser: its tray menu and its error messages. */
export type TrayLabels = {
  readonly tooltip: string;
  readonly open: string;
  readonly quit: string;
  readonly couldNotStart: string;
  readonly stopped: string;
  readonly endedSilently: (code: string) => string;
};

const ENGLISH: TrayLabels = {
  tooltip: 'Cubo',
  open: 'Open Cubo',
  quit: 'Quit',
  couldNotStart: 'Cubo could not start',
  stopped: 'Cubo stopped',
  endedSilently: (code) => `The office ended without a message (exit code ${code}).`,
};

const PORTUGUESE: TrayLabels = {
  tooltip: 'Cubo',
  open: 'Abrir o Cubo',
  quit: 'Sair',
  couldNotStart: 'O Cubo não conseguiu arrancar',
  stopped: 'O Cubo parou',
  endedSilently: (code) => `O escritório terminou sem mensagem (código de saída ${code}).`,
};

/** Portuguese for a system in any Portuguese, English otherwise. */
export function trayLabels(locale: string): TrayLabels {
  return /^pt(-|$)/i.test(locale) ? PORTUGUESE : ENGLISH;
}
