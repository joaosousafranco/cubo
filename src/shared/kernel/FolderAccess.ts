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
  /** Set when the office needed to write there (to make the task's folder), not to read. */
  readonly need?: 'write';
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

/**
 * A path in single quotes for a POSIX shell, where nothing expands (not even history's "!"); a quote in it closes the
 * quotes, is escaped and opens them again.
 */
export function shellQuoted(path: string): string {
  return `'${path.replaceAll("'", "'\\''")}'`;
}

/** Control characters, a line break among them, which would end or bend a command typed with the path in it. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what a path to type must not hold.
const CONTROL = /[\u0000-\u001f\u007f]/;

/**
 * The command that makes the person the owner of the paths again; none on Windows, which only has its Security tab, and
 * none for a path a command could not hold safely, whose name was made to look like something else.
 */
export function accessFixFor(system: AccessSystem, paths: readonly string[]): string | undefined {
  if (system === 'windows' || paths.length === 0 || paths.some((path) => CONTROL.test(path))) return undefined;
  return `sudo chown -R "$USER" ${paths.map(shellQuoted).join(' ')}`;
}

/**
 * The command that makes a folder for the person to write in, or gives them the one there: for a folder the office makes
 * beside the floor's, whose parent the person's account may not write in. None on Windows, nor for a path with control
 * characters.
 */
export function makeFolderFixFor(system: AccessSystem, folder: string): string | undefined {
  if (system === 'windows' || CONTROL.test(folder)) return undefined;
  const quoted = shellQuoted(folder);
  return `sudo mkdir -p ${quoted} && sudo chown -R "$USER" ${quoted}`;
}

/** What the office needed a folder for, and the fix that gives it, when it is not the usual one for reading. */
export type AccessNeed = { readonly need?: 'write'; readonly fix?: string };

/** The question for the refused paths of a folder: the first ones listed, the rest counted, with the fix for them. */
export function folderAccessQuestion(
  folder: string,
  refused: readonly string[],
  system: AccessSystem,
  { need, fix: given }: AccessNeed = {},
): FolderAccessQuestion {
  const paths = [...new Set(refused)];
  const listed = paths.slice(0, MAX_LISTED_PATHS);
  const fix = need ? given : accessFixFor(system, listed);
  return {
    folder,
    ...(need ? { need } : {}),
    paths: listed,
    more: paths.length - listed.length,
    system,
    ...(fix ? { fix } : {}),
  };
}
