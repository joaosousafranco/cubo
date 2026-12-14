import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { TerminalFailure } from '../models/terminal/failures/TerminalFailure';

/** A shell running in a pseudo-terminal. */
export type PseudoTerminal = {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  /** Ends the shell and what it started. */
  kill(): void;
  onData(listener: (data: string) => void): void;
  onExit(listener: (exitCode: number) => void): void;
};

/** A program to run instead of the shell, with its arguments and more environment on top of the office's. */
export type TerminalCommand = {
  readonly file: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
};

/** Starts this computer's shell, or a command, in a pseudo-terminal: ConPTY on Windows, a pty elsewhere. */
export type PseudoTerminals = {
  spawn(options: {
    readonly cwd: string;
    readonly cols: number;
    readonly rows: number;
    readonly command?: TerminalCommand;
  }): Result<PseudoTerminal, TerminalFailure>;
};
