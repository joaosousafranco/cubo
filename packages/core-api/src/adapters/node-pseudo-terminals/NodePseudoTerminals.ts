import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { spawn as ptySpawn } from 'node-pty';

import { OFFICE_TERMINAL_MARKER } from '../../domain/models/OfficeTerminalMarker';
import { TerminalFailure } from '../../domain/models/TerminalFailure';
import type {
  PseudoTerminal,
  PseudoTerminals,
  TerminalCommand,
} from '../../domain/ports/PseudoTerminals';

type Environment = Readonly<Record<string, string | undefined>>;

/** What the office needs of a started pseudo-terminal. */
export type Pty = {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  onData(listener: (data: string) => void): unknown;
  onExit(listener: (event: { exitCode: number }) => void): unknown;
};

/** How a pseudo-terminal starts. */
export type PtyOptions = {
  name: string;
  cwd: string;
  cols: number;
  rows: number;
  env: Record<string, string>;
};

/** Shells in pseudo-terminals through node-pty: ConPTY on Windows, a pty on Linux and macOS. */
@Injectable()
export class NodePseudoTerminals implements PseudoTerminals {
  protected readonly platform: NodeJS.Platform = process.platform;
  protected readonly environment: Environment = process.env;

  spawn(options: {
    readonly cwd: string;
    readonly cols: number;
    readonly rows: number;
    readonly command?: TerminalCommand;
  }): Result<PseudoTerminal, TerminalFailure> {
    const [file, args] = options.command ? this.commandLine(options.command) : [this.shell(), []];
    try {
      const pty = this.spawnPty(file, args, {
        name: 'xterm-256color',
        cwd: options.cwd,
        cols: options.cols,
        rows: options.rows,
        env: { ...this.shellEnvironment(), ...options.command?.env },
      });
      return Ok({
        write: (data) => pty.write(data),
        resize: (cols, rows) => {
          try {
            pty.resize(Math.max(1, cols), Math.max(1, rows));
          } catch {
            // The shell ended meanwhile.
          }
        },
        kill: () => {
          try {
            pty.kill();
          } catch {
            // The shell ended meanwhile.
          }
        },
        onData: (listener) => {
          pty.onData(listener);
        },
        onExit: (listener) => {
          pty.onExit(({ exitCode }) => listener(exitCode));
        },
      });
    } catch (error) {
      return Fail(new TerminalFailure(error instanceof Error ? error.message : String(error)));
    }
  }

  /**
   * The shell a terminal runs: the user's own on Linux and macOS, else bash, else sh; PowerShell on Windows, the newer one
   * when it is installed, else the command prompt.
   */
  shell(): string {
    const env = this.environment;
    if (this.platform === 'win32')
      return this.onPath(['pwsh.exe', 'powershell.exe']) ?? env.COMSPEC ?? 'cmd.exe';
    if (env.SHELL && this.exists(env.SHELL)) return env.SHELL;
    return ['/bin/bash', '/bin/sh'].find((path) => this.exists(path)) ?? '/bin/sh';
  }

  /**
   * The environment a terminal's shell starts with: the office's own, saying the terminal speaks colour, and marking the
   * terminal as the office's (so a `cubo` run inside it prints no console link).
   */
  shellEnvironment(): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(this.environment))
      if (value !== undefined) result[key] = value;
    return {
      ...result,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      [OFFICE_TERMINAL_MARKER]: '1',
    };
  }

  /**
   * How a command starts: as it is on Linux and macOS; on Windows through the command prompt, which finds `npm` and other
   * `.cmd` programs on the PATH as a shell would.
   */
  commandLine(command: TerminalCommand): [string, string[]] {
    if (this.platform !== 'win32') return [command.file, [...command.args]];
    return [
      this.environment.COMSPEC ?? 'cmd.exe',
      ['/d', '/s', '/c', command.file, ...command.args],
    ];
  }

  protected spawnPty(file: string, args: string[], options: PtyOptions): Pty {
    return ptySpawn(file, args, options);
  }

  protected exists(path: string): boolean {
    return existsSync(path);
  }

  /** The first of `names` found on the PATH, as a full path. */
  private onPath(names: readonly string[]): string | undefined {
    const folders = (this.environment.PATH ?? this.environment.Path ?? '')
      .split(delimiter)
      .filter(Boolean);
    for (const name of names) {
      const found = folders.map((folder) => join(folder, name)).find((path) => this.exists(path));
      if (found) return found;
    }
    return undefined;
  }
}
