import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { spawn as ptySpawn } from 'node-pty';

import { TerminalFailure } from '../../domain/models/terminal/failures/TerminalFailure';
import type { PseudoTerminal, PseudoTerminals, TerminalCommand } from '../../domain/ports/PseudoTerminals';

type Environment = Readonly<Record<string, string | undefined>>;

type Pty = {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
  onData(listener: (data: string) => void): unknown;
  onExit(listener: (event: { exitCode: number }) => void): unknown;
};

type Spawn = (
  file: string,
  args: string[],
  options: { name: string; cwd: string; cols: number; rows: number; env: Record<string, string> },
) => Pty;

/** The first of `names` found on the PATH, as a full path. */
function onPath(names: readonly string[], env: Environment, exists: (path: string) => boolean): string | undefined {
  const folders = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean);
  for (const name of names) {
    const found = folders.map((folder) => join(folder, name)).find(exists);
    if (found) return found;
  }
  return undefined;
}

/**
 * The shell a terminal runs: the user's own on Linux and macOS, else bash, else sh; PowerShell on Windows, the newer one
 * when it is installed, else the command prompt.
 */
export function shellFor(platform: NodeJS.Platform, env: Environment, exists: (path: string) => boolean): string {
  if (platform === 'win32') return onPath(['pwsh.exe', 'powershell.exe'], env, exists) ?? env.COMSPEC ?? 'cmd.exe';
  if (env.SHELL && exists(env.SHELL)) return env.SHELL;
  return ['/bin/bash', '/bin/sh'].find(exists) ?? '/bin/sh';
}

/** The environment a terminal's shell starts with: the office's own, saying the terminal speaks colour. */
export function shellEnvironment(env: Environment): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) if (value !== undefined) result[key] = value;
  return { ...result, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
}

/**
 * How a command starts: as it is on Linux and macOS; on Windows through the command prompt, which finds `npm` and other
 * `.cmd` programs on the PATH as a shell would.
 */
export function commandLine(platform: NodeJS.Platform, env: Environment, command: TerminalCommand): [string, string[]] {
  if (platform !== 'win32') return [command.file, [...command.args]];
  return [env.COMSPEC ?? 'cmd.exe', ['/d', '/s', '/c', command.file, ...command.args]];
}

/** Shells in pseudo-terminals through node-pty: ConPTY on Windows, a pty on Linux and macOS. */
export class NodePseudoTerminals implements PseudoTerminals {
  constructor(
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly env: Environment = process.env,
    private readonly spawnPty: Spawn = ptySpawn,
    private readonly exists: (path: string) => boolean = existsSync,
  ) {}

  spawn(options: {
    readonly cwd: string;
    readonly cols: number;
    readonly rows: number;
    readonly command?: TerminalCommand;
  }): Result<PseudoTerminal, TerminalFailure> {
    const [file, args] = options.command
      ? commandLine(this.platform, this.env, options.command)
      : [shellFor(this.platform, this.env, this.exists), []];
    try {
      const pty = this.spawnPty(file, args, {
        name: 'xterm-256color',
        cwd: options.cwd,
        cols: options.cols,
        rows: options.rows,
        env: { ...shellEnvironment(this.env), ...options.command?.env },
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
}
