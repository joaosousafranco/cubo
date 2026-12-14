/** How the office runs a Node.js script: the program to start, and what its environment needs on top of the office's. */
export type NodeRuntime = { readonly command: string; readonly env: Readonly<Record<string, string>> };

/** Makes the desktop app's own executable run a script as plain Node.js. */
export const ELECTRON_RUN_AS_NODE = 'ELECTRON_RUN_AS_NODE';

/**
 * The Node.js the office runs its scripts with: its own. Inside the desktop app that executable is the app's, which runs
 * scripts as Node.js only when it is told to.
 */
export function nodeRuntime(
  versions: Readonly<Record<string, string | undefined>> = process.versions,
  execPath: string = process.execPath,
): NodeRuntime {
  return { command: execPath, env: versions['electron'] ? { [ELECTRON_RUN_AS_NODE]: '1' } : {} };
}

/**
 * The desktop app starts the office with the marker set. Removed at start so that the agents and terminals the office
 * starts do not inherit it: any desktop app a user starts from a Cubo terminal would otherwise run as Node.js.
 */
export function forgetElectronMarker(env: NodeJS.ProcessEnv = process.env): void {
  delete env[ELECTRON_RUN_AS_NODE];
}
