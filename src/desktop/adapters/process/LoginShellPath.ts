import { execFile } from 'node:child_process';

/** How long the user's shell has to start and print its PATH. */
export const LOGIN_SHELL_TIMEOUT_MS = 5000;

const MARK = '__CUBO_PATH__';
const PRINTED_PATH = new RegExp(`${MARK}(.+?)${MARK}`, 's');

export type RunCommand = (file: string, args: readonly string[]) => Promise<string | undefined>;

/** What a command printed, or nothing when it fails or takes too long. */
export function runCommand(
  file: string,
  args: readonly string[],
  timeoutMs: number = LOGIN_SHELL_TIMEOUT_MS,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(file, [...args], { timeout: timeoutMs, windowsHide: true }, (error, stdout) =>
      resolve(error ? undefined : stdout),
    );
  });
}

/**
 * The PATH the user has in a terminal. Apps started from the Finder or a desktop launcher on macOS and Linux get a
 * bare PATH, in which agents would not find npx, git or the user's tools. Windows gives apps the user's PATH already.
 */
export async function loginShellPath(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  run: RunCommand = runCommand,
): Promise<string | undefined> {
  if (platform === 'win32') return undefined;
  const printed = await run(env['SHELL'] || '/bin/sh', ['-ilc', `printf '${MARK}%s${MARK}' "$PATH"`]);
  return printed ? PRINTED_PATH.exec(printed)?.[1] : undefined;
}
