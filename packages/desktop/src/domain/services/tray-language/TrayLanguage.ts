import type { TrayLabels } from '../../models/TrayLabels';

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

/** The language of the desktop app's own texts: Portuguese for a system in any Portuguese, English otherwise. */
export class TrayLanguage {
  labelsFor(locale: string): TrayLabels {
    return /^pt(-|$)/i.test(locale) ? PORTUGUESE : ENGLISH;
  }
}
