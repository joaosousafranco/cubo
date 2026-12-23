import { execFile } from 'node:child_process';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import { GitFailure } from './GitFailure';

/** The git program the office runs. */
export const GIT_PROGRAM = 'git';

/** The most git may print for one command. */
const MAX_OUTPUT = 16 * 1024 * 1024;

/** Runs git in a folder, never asking for credentials. */
@Injectable()
export class GitCommand {
  protected readonly program: string = GIT_PROGRAM;

  /** Runs git in a folder and gives back what it printed. */
  async run(
    folder: string,
    args: readonly string[],
    env: Readonly<Record<string, string>> = {},
  ): Promise<Result<string, WorkspaceFailure>> {
    const [bytes, failure] = await this.runBytes(folder, args, env);
    return failure ? Fail(failure) : Ok(bytes.toString('utf8'));
  }

  /** Runs git in a folder with what it reads on its standard input, such as paths too many for a command line. */
  async runWithInput(
    folder: string,
    args: readonly string[],
    input: string,
  ): Promise<Result<string, WorkspaceFailure>> {
    const [bytes, failure] = await this.execute(folder, args, {}, input);
    return failure ? Fail(failure) : Ok(bytes.toString('utf8'));
  }

  /** Runs git in a folder and gives back what it printed, byte for byte: a file's contents, which may not be text. */
  runBytes(
    folder: string,
    args: readonly string[],
    env: Readonly<Record<string, string>> = {},
  ): Promise<Result<Buffer, WorkspaceFailure>> {
    return this.execute(folder, args, env, undefined);
  }

  private execute(
    folder: string,
    args: readonly string[],
    env: Readonly<Record<string, string>>,
    input: string | undefined,
  ): Promise<Result<Buffer, WorkspaceFailure>> {
    return new Promise((resolve) => {
      const child = execFile(
        this.program,
        [...args],
        {
          cwd: folder,
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
          windowsHide: true,
          maxBuffer: MAX_OUTPUT,
          encoding: 'buffer',
        },
        (error, stdout, stderr) => {
          if (!error) return resolve(Ok(stdout));
          if (typeof error.code === 'string')
            return resolve(Fail(new WorkspaceFailure(`git is not available: ${error.message}`)));
          const what = `git ${args.slice(0, 2).join(' ')}`;
          resolve(
            Fail(new GitFailure(`${what} failed: ${this.printed(stderr, stdout)}`, error.code)),
          );
        },
      );
      if (input !== undefined) {
        // Git may exit before it reads all its input (a failure found at once): writing then breaks the pipe. What git
        // printed and its exit code, given to the callback above, already tell the outcome, so the broken pipe adds
        // nothing and must not go unhandled.
        child.stdin!.on('error', () => undefined);
        child.stdin!.end(input);
      }
    });
  }

  /** What git printed on both streams: it tells some failures, such as a merge's conflicts, on stdout. */
  private printed(stderr: Buffer, stdout: Buffer): string {
    return [stderr, stdout]
      .map((stream) => stream.toString('utf8').trim())
      .filter(Boolean)
      .join('\n');
  }
}
