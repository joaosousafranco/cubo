/** The operating systems the office tells a fix for: each gives the person a different way to grant access. */
export type AccessSystem = 'linux' | 'mac' | 'windows';

/** What the office was doing with a path when the operating system refused it. */
export type AccessOperation = 'read' | 'list' | 'write' | 'create';

/** How many refused paths a question lists; the rest are counted. */
export const MAX_LISTED_PATHS = 20;

/** How a transcript notice lists the paths left out of a task's copy: this code, then one path a line. */
export const LEFT_OUT_NOTICE = 'office:left-out';

/** The answers to a question about folder access, by option id. */
export const ACCESS_OPTIONS = {
  retry: 'access:retry',
  leaveOut: 'access:leave-out',
  inPlace: 'access:in-place',
  cancel: 'access:cancel',
} as const;

export type AccessOptionId = (typeof ACCESS_OPTIONS)[keyof typeof ACCESS_OPTIONS];

/**
 * The office may not read or write some paths of a floor's folder and asks the person what to do: the paths it lists (the
 * first ones), how many more there are, and the fix for their system. The office never changes permissions itself.
 */
export type FolderAccessQuestion = {
  /** The folder the office was preparing for the task. */
  readonly folder: string;
  readonly paths: readonly string[];
  readonly more: number;
  readonly system: AccessSystem;
  /** The command that gives the person the paths back, where their system has one to type. */
  readonly fix?: string;
};

/** The system the office runs on, as it tells a fix; every Unix but macOS takes the Linux fix. */
export function accessSystemOf(platform: string): AccessSystem {
  if (platform === 'win32') return 'windows';
  return platform === 'darwin' ? 'mac' : 'linux';
}

/** A path in double quotes for a POSIX shell, with what the shell would expand inside them escaped. */
export function shellQuoted(path: string): string {
  return `"${path.replace(/[\\"$`]/g, (character) => `\\${character}`)}"`;
}

/** The command that makes the person the owner of the paths again; Windows has none to type, only its Security tab. */
export function accessFixFor(system: AccessSystem, paths: readonly string[]): string | undefined {
  if (system === 'windows' || paths.length === 0) return undefined;
  return `sudo chown -R "$USER" ${paths.map(shellQuoted).join(' ')}`;
}

/** The question for the refused paths of a folder: the first ones listed, the rest counted, with the fix for them. */
export function folderAccessQuestion(
  folder: string,
  refused: readonly string[],
  system: AccessSystem,
): FolderAccessQuestion {
  const paths = [...new Set(refused)];
  const listed = paths.slice(0, MAX_LISTED_PATHS);
  const fix = accessFixFor(system, listed);
  return { folder, paths: listed, more: paths.length - listed.length, system, ...(fix ? { fix } : {}) };
}
