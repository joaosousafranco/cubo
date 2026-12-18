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
  /**
   * Set when too many paths were refused to name each and the fix covers the folder they share instead: it changes the
   * owner and permissions of everything inside it, not only the refused paths.
   */
  readonly shared?: string;
};

/** Control characters, a line break among them, which would end or bend a command typed with the path in it. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what a path to type must not hold.
const CONTROL = /[\u0000-\u001f\u007f]/;

/** What a fix names, and the folder it covers whole when it could not name each refused path. */
export type FixPaths = { readonly paths: readonly string[]; readonly shared?: string };

/** What the office needed a folder for, and the fix that gives it, when it is not the usual one for reading. */
export type AccessNeed = { readonly need?: 'write'; readonly fix?: string };

/** What the office tells a person whose operating system refused it a floor's folder, and the fix it offers. */
export class FolderAccess {
  /** The system the office runs on, as it tells a fix; every Unix but macOS takes the Linux fix. */
  accessSystemOf(platform: string): AccessSystem {
    if (platform === 'win32') return 'windows';
    return platform === 'darwin' ? 'mac' : 'linux';
  }

  /**
   * A path in single quotes for a POSIX shell, where nothing expands (not even history's "!"); a quote in it closes the
   * quotes, is escaped and opens them again.
   */
  shellQuoted(path: string): string {
    return `'${path.replaceAll("'", "'\\''")}'`;
  }

  /**
   * Gives the person their quoted paths back: makes them the owner, then lets the owner read and write them, and open the
   * folders among them; the second part is what a path they already own but may not use (chmod 000) needs.
   */
  private giveBack(quoted: string): string {
    return `sudo chown -R "$USER" ${quoted} && sudo chmod -R u+rwX ${quoted}`;
  }

  /**
   * The command that gives the person the paths back; none on Windows, which only has its Security tab, and none for a path
   * a command could not hold safely, whose name was made to look like something else.
   */
  accessFixFor(system: AccessSystem, paths: readonly string[]): string | undefined {
    if (system === 'windows' || paths.length === 0 || paths.some((path) => CONTROL.test(path)))
      return undefined;
    return this.giveBack(paths.map((path) => this.shellQuoted(path)).join(' '));
  }

  /**
   * The command that makes a folder for the person to write in, or gives them the one there: for a folder the office makes
   * beside the floor's, whose parent the person's account may not write in. None on Windows, nor for a path with control
   * characters.
   */
  makeFolderFixFor(system: AccessSystem, folder: string): string | undefined {
    if (system === 'windows' || CONTROL.test(folder)) return undefined;
    const quoted = this.shellQuoted(folder);
    return `sudo mkdir -p ${quoted} && ${this.giveBack(quoted)}`;
  }

  /** A folder's path with no "/" at its end, but the root's. */
  private trimmed(path: string): string {
    return path.length > 1 ? path.replace(/\/+$/, '') : path;
  }

  /**
   * Where a path of a folder ("/" between its folders) is on disk: after the folder, with the separator the folder's own
   * path uses (Windows's "\\" when it has no "/").
   */
  pathOnDisk(folder: string, path: string): string {
    const separator = folder.includes('\\') && !folder.includes('/') ? '\\' : '/';
    const top = folder.endsWith(separator) ? folder.slice(0, -separator.length) : folder;
    return [top, ...path.split('/')].join(separator);
  }

  /** Whether a path is the folder or inside it. */
  private isWithin(path: string, folder: string): boolean {
    return path === folder || path.startsWith(folder === '/' ? folder : `${folder}/`);
  }

  /**
   * What a fix for refused paths of a folder names, so it covers every one of them: each path once, none inside another
   * (the fix is recursive), or past the listed limit the deepest folder they share, never above the floor's folder. None
   * when a path is outside the folder.
   */
  fixPathsFor(folder: string, refused: readonly string[]): FixPaths {
    const top = this.trimmed(folder);
    const paths = [...new Set(refused.map((path) => this.trimmed(path)))];
    if (paths.some((path) => !this.isWithin(path, top))) return { paths: [] };
    const covering = paths.filter(
      (path) => !paths.some((other) => other !== path && this.isWithin(path, other)),
    );
    if (covering.length <= MAX_LISTED_PATHS) return { paths: covering };
    // Every path is inside the floor's folder, so the folder they share is too.
    const shared = this.sharedFolder(covering);
    return { paths: [shared], shared };
  }

  /** The fix for what a fix names, and the folder it covers whole, when the person's system has a command for it. */
  accessFixOf(
    system: AccessSystem,
    targets: FixPaths,
  ): Pick<FolderAccessQuestion, 'fix' | 'shared'> {
    const fix = this.accessFixFor(system, targets.paths);
    if (!fix) return {};
    return { fix, ...(targets.shared ? { shared: targets.shared } : {}) };
  }

  /** The deepest folder some paths share. */
  private sharedFolder(paths: readonly string[]): string {
    const [first = [], ...rest] = paths.map((path) => path.split('/'));
    let length = first.length;
    for (const parts of rest) {
      let at = 0;
      while (at < length && parts[at] === first[at]) at += 1;
      length = at;
    }
    return first.slice(0, length).join('/') || '/';
  }

  /** The question for the refused paths of a folder: the first ones listed, the rest counted, with the fix for them. */
  folderAccessQuestion(
    folder: string,
    refused: readonly string[],
    system: AccessSystem,
    { need, fix: given }: AccessNeed = {},
  ): FolderAccessQuestion {
    const paths = [...new Set(refused)];
    const listed = paths.slice(0, MAX_LISTED_PATHS);
    const fixed = need
      ? given
        ? { fix: given }
        : {}
      : this.accessFixOf(system, this.fixPathsFor(folder, paths));
    return {
      folder,
      ...(need ? { need } : {}),
      paths: listed,
      more: paths.length - listed.length,
      system,
      ...fixed,
    };
  }
}
