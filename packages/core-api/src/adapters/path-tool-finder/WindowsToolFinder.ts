import { win32 } from 'node:path';

import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ProgramRunner } from '../../domain/ports/ProgramRunner';
import { PathToolFinder } from './PathToolFinder';

/** Where Windows keeps the `PATH` a new program starts with: the machine's, then the user's. */
const REGISTRY_KEYS = [
  {
    short: 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
    full: 'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
  },
  { short: 'HKCU\\Environment', full: 'HKEY_CURRENT_USER\\Environment' },
] as const;

/**
 * What `reg` prints in place of letters it cannot give: bytes of its console code page that are no UTF-8, or a `?` for a
 * letter that code page lacks. No folder's name holds either.
 */
const UNREADABLE = /[\uFFFD?]/;

const REGISTRY_LIMITS = { timeoutMs: 5000, maxBytes: 64 * 1024 };

const DEFAULT_EXTENSIONS = '.COM;.EXE';
/**
 * Programs and scripts of the command interpreter are reported: `npm.cmd` is how npm is installed. A `.vbs` or `.js` in
 * `PATHEXT` is a script the system opens, not a tool. A `.cmd` or `.bat` is only found, never run (see `ProgramToolVersions`).
 */
const PROGRAM_EXTENSIONS = ['.exe', '.com', '.cmd', '.bat'];

/** The `PATH` on Windows, where a command is a file with `.exe`, `.com`, `.cmd` or `.bat`, as `PATHEXT` lists them. */
@Injectable()
export class WindowsToolFinder extends PathToolFinder {
  override readonly platform: NodeJS.Platform = 'win32';
  protected override readonly paths: typeof win32 = win32;

  /** What the registry's `PATH` held, by key, when it was last read; nothing until then. */
  private readonly registered = new Map<string, readonly string[]>();

  constructor(private readonly runner: ProgramRunner) {
    super();
  }

  /**
   * The office's own `PATH` is from when it started: an installer changes only the registry's. A key that cannot be read
   * keeps what it gave before.
   */
  override async refresh(): Promise<void> {
    for (const key of REGISTRY_KEYS) {
      const [value, garbled] = await this.registryPath(key);
      if (value === undefined) continue;
      const folders = this.expand(value.trim()).split(';');
      // A garbled value adds what it can, and takes nothing away that was read well before.
      const before = garbled ? (this.registered.get(key.short) ?? []) : [];
      this.registered.set(key.short, [...new Set([...before, ...folders])]);
    }
  }

  protected pathEntries(): readonly string[] {
    return [...(this.variable('PATH') ?? '').split(';'), ...[...this.registered.values()].flat()];
  }

  /**
   * A key's `Path`, as written. `reg` prints in the console's code page, so a value with letters that are no UTF-8 is
   * asked again of PowerShell, which can give it; when that fails, the folders `reg` could print are still used.
   */
  private async registryPath(
    key: (typeof REGISTRY_KEYS)[number],
  ): Promise<readonly [value: string | undefined, garbled: boolean]> {
    const [output] = await this.runner.runSystem(
      'reg',
      ['query', key.short, '/v', 'Path'],
      REGISTRY_LIMITS,
    );
    const value = /^\s+Path\s+REG(?:_EXPAND)?_SZ\s+(.*)$/im.exec(
      output?.code === 0 ? output.stdout : '',
    )?.[1];
    if (value === undefined || !UNREADABLE.test(value)) return [value, false];
    const [again] = await this.runner.runSystem(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; (Get-Item -LiteralPath 'Registry::${key.full}').GetValue('Path', '', 'DoNotExpandEnvironmentNames')`,
      ],
      REGISTRY_LIMITS,
    );
    return again?.code === 0 && again.stdout.trim() ? [again.stdout, false] : [value, true];
  }

  /** `%NAME%` as Windows expands it; a name that is not set stays, and its folder is then not an absolute one. */
  private expand(value: string): string {
    return value.replace(/%([^%;]+)%/g, (text, name: string) => this.variable(name) ?? text);
  }

  protected extraFolders(): readonly string[] {
    return [];
  }

  /** The command with each extension, and as written only when it already ends in one. */
  protected fileNames(command: string): readonly string[] {
    const extensions = (this.variable('PATHEXT') ?? DEFAULT_EXTENSIONS)
      .split(';')
      .filter((extension) => PROGRAM_EXTENSIONS.includes(extension.toLowerCase()));
    const written = extensions.some((extension) =>
      command.toLowerCase().endsWith(extension.toLowerCase()),
    );
    return [
      ...(written ? [command] : []),
      ...extensions.map((extension) => `${command}${extension}`),
    ];
  }

  /** A variable whatever the case of its name: `Path` and `PATH` are the same one on Windows. */
  private variable(name: string): string | undefined {
    const key = Object.keys(this.env).find((each) => each.toLowerCase() === name.toLowerCase());
    return key ? this.env[key] : undefined;
  }
}
