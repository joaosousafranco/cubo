import { execFile } from 'node:child_process';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';

/** Runs git in a folder, never asking for credentials, and gives back what it printed. */
export async function runGit(
  folder: string,
  args: readonly string[],
  executable = 'git',
  env: Readonly<Record<string, string>> = {},
): Promise<Result<string, WorkspaceFailure>> {
  const [bytes, failure] = await runGitBytes(folder, args, executable, env);
  return failure ? Fail(failure) : Ok(bytes.toString('utf8'));
}

/** Runs git in a folder and gives back what it printed, byte for byte: a file's contents, which may not be text. */
export function runGitBytes(
  folder: string,
  args: readonly string[],
  executable = 'git',
  env: Readonly<Record<string, string>> = {},
): Promise<Result<Buffer, WorkspaceFailure>> {
  return new Promise((resolve) => {
    execFile(
      executable,
      [...args],
      {
        cwd: folder,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
        encoding: 'buffer',
      },
      (error, stdout, stderr) => {
        if (!error) return resolve(Ok(stdout));
        const what = `git ${args.slice(0, 2).join(' ')}`;
        resolve(
          Fail(
            new WorkspaceFailure(
              typeof error.code === 'string'
                ? `git is not available: ${error.message}`
                : `${what} failed: ${stderr.toString('utf8').trim()}`,
            ),
          ),
        );
      },
    );
  });
}
