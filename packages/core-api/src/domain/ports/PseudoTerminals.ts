import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { TerminalFailure } from '../models/TerminalFailure';

/** A shell running in a pseudo-terminal. */
export abstract class PseudoTerminal {
  abstract write(data: string): void;
  abstract resize(cols: number, rows: number): void;
  /** Ends the shell and what it started. */
  abstract kill(): void;
  abstract onData(listener: (data: string) => void): void;
  abstract onExit(listener: (exitCode: number) => void): void;
}

/** A program to run instead of the shell, with its arguments and more environment on top of the office's. */
export type TerminalCommand = {
  readonly file: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
};

/** Starts this computer's shell, or a command, in a pseudo-terminal: ConPTY on Windows, a pty elsewhere. */
export abstract class PseudoTerminals {
  abstract spawn(options: {
    readonly cwd: string;
    readonly cols: number;
    readonly rows: number;
    readonly command?: TerminalCommand;
  }): Result<PseudoTerminal, TerminalFailure>;
}
