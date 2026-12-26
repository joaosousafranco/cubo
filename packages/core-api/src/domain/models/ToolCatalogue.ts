import { Injectable } from '@nestjs/common';

/** The package managers whose ids the catalogue holds. */
export const PACKAGE_MANAGERS = ['brew', 'apt', 'winget'] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

/** One tool Cubo knows: how to find it, how to ask its version and what each package manager calls it. */
export type CatalogueTool = {
  readonly name: string;
  /** The commands to look for on the `PATH`, best first, on macOS and Linux and on Windows. */
  readonly commands: {
    readonly unix: readonly string[];
    readonly win32: readonly string[];
  };
  /** The arguments that make the tool print its version; left out when the office does not run the tool at all. */
  readonly versionArgs?: readonly string[];
  /** Reads the version out of what the tool printed: its first capture group. */
  readonly versionPattern: RegExp;
  /** The id each manager gives the package; left out where its package would not give the command. */
  readonly packages: Readonly<Partial<Record<PackageManager, string>>>;
  /**
   * The publisher winget names for the package, as the winget index spells it: pinned, so a package whose publisher
   * changes is refused until a person reviews the pin. Present for every tool that has a winget id.
   */
  readonly wingetPublisher?: string;
};

/** The first dotted number a tool prints, as `jq-1.7.1`, `v22.1.0` or `Python 3.13.5` say it. */
const DOTTED = /(\d+(?:\.\d+)+(?:-\d+)?)/;

/**
 * The starting list. Each package id was checked against its manager's public index (Homebrew's formula API, Debian's
 * and Ubuntu's archives, winget-pkgs); an id is left out where the package is not there, or would not give the command:
 *
 * - `yq`: Debian's and Ubuntu's `yq` is another program, a wrapper of `jq` for YAML.
 * - `magick`: Ubuntu's `imagemagick` is version 6, with `convert` only, and Debian's `magick` is a link its package makes.
 * - `pwsh` and `duckdb`: not in Debian or Ubuntu. `awk`, `sed` and `csvkit`: not in winget.
 * - `sed` on Homebrew: `gnu-sed` installs `gsed`, not `sed`.
 */
const TOOLS: readonly CatalogueTool[] = [
  {
    name: 'node',
    commands: { unix: ['node'], win32: ['node'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'node', apt: 'nodejs', winget: 'OpenJS.NodeJS' },
    wingetPublisher: 'Node.js Foundation',
  },
  {
    name: 'npm',
    commands: { unix: ['npm'], win32: ['npm'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'node', apt: 'npm', winget: 'OpenJS.NodeJS' },
    wingetPublisher: 'Node.js Foundation',
  },
  {
    name: 'python',
    commands: { unix: ['python3', 'python'], win32: ['py', 'python', 'python3'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'python@3.13', apt: 'python3', winget: 'Python.Python.3.13' },
    wingetPublisher: 'Python Software Foundation',
  },
  {
    name: 'git',
    commands: { unix: ['git'], win32: ['git'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'git', apt: 'git', winget: 'Git.Git' },
    wingetPublisher: 'The Git Development Community',
  },
  {
    name: 'gh',
    commands: { unix: ['gh'], win32: ['gh'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'gh', apt: 'gh', winget: 'GitHub.cli' },
    wingetPublisher: 'GitHub, Inc.',
  },
  {
    name: 'jq',
    commands: { unix: ['jq'], win32: ['jq'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'jq', apt: 'jq', winget: 'jqlang.jq' },
    wingetPublisher: 'jqlang',
  },
  {
    name: 'yq',
    commands: { unix: ['yq'], win32: ['yq'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'yq', winget: 'MikeFarah.yq' },
    wingetPublisher: 'Mike Farah',
  },
  {
    name: 'sqlite3',
    commands: { unix: ['sqlite3'], win32: ['sqlite3'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'sqlite', apt: 'sqlite3', winget: 'SQLite.SQLite' },
    wingetPublisher: 'SQLite',
  },
  {
    name: 'pandoc',
    commands: { unix: ['pandoc'], win32: ['pandoc'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'pandoc', apt: 'pandoc', winget: 'JohnMacFarlane.Pandoc' },
    wingetPublisher: 'John MacFarlane',
  },
  {
    name: 'ffmpeg',
    commands: { unix: ['ffmpeg'], win32: ['ffmpeg'] },
    versionArgs: ['-version'],
    versionPattern: DOTTED,
    packages: { brew: 'ffmpeg', apt: 'ffmpeg', winget: 'Gyan.FFmpeg' },
    wingetPublisher: 'Gyan',
  },
  {
    name: 'magick',
    commands: { unix: ['magick'], win32: ['magick'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'imagemagick', winget: 'ImageMagick.ImageMagick' },
    wingetPublisher: 'ImageMagick Studio LLC',
  },
  {
    name: 'rg',
    commands: { unix: ['rg'], win32: ['rg'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'ripgrep', apt: 'ripgrep', winget: 'BurntSushi.ripgrep.MSVC' },
    wingetPublisher: 'BurntSushi',
  },
  {
    name: 'curl',
    commands: { unix: ['curl'], win32: ['curl'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'curl', apt: 'curl', winget: 'cURL.cURL' },
    wingetPublisher: 'curl',
  },
  {
    name: 'pwsh',
    commands: { unix: ['pwsh'], win32: ['pwsh', 'powershell'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'powershell', winget: 'Microsoft.PowerShell' },
    wingetPublisher: 'Microsoft Corporation',
  },
  {
    name: 'awk',
    commands: { unix: ['awk'], win32: ['awk'] },
    versionPattern: DOTTED,
    packages: { brew: 'gawk', apt: 'gawk' },
  },
  {
    name: 'sed',
    commands: { unix: ['sed'], win32: ['sed'] },
    versionPattern: DOTTED,
    packages: { apt: 'sed' },
  },
  {
    name: 'csvkit',
    commands: { unix: ['csvlook'], win32: ['csvlook'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'csvkit', apt: 'csvkit' },
  },
  {
    name: 'duckdb',
    commands: { unix: ['duckdb'], win32: ['duckdb'] },
    versionArgs: ['--version'],
    versionPattern: DOTTED,
    packages: { brew: 'duckdb', winget: 'DuckDB.cli' },
    wingetPublisher: 'DuckDB',
  },
];

/** What an id of each manager looks like: a name made of the characters the manager allows, nothing a shell would read. */
export const ID_SHAPES: Readonly<Record<PackageManager, RegExp>> = {
  brew: /^[a-z0-9][a-z0-9+._@-]{0,99}$/,
  apt: /^[a-z0-9][a-z0-9+.-]{1,63}$/,
  winget: /^(?=.{3,128}$)[A-Za-z0-9][A-Za-z0-9-]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*)+$/,
};

/** The tools Cubo knows, shipped with it: the same on every floor, because tools belong to the machine. */
@Injectable()
export class ToolCatalogue {
  /** Every tool, in the order the lists show them. */
  all(): readonly CatalogueTool[] {
    return TOOLS;
  }

  find(name: string): CatalogueTool | undefined {
    return TOOLS.find((tool) => tool.name === name);
  }

  /** The commands to look for on a system, best first; a system that is not macOS or Windows is read as Linux. */
  commandsOf(tool: CatalogueTool, platform: NodeJS.Platform): readonly string[] {
    return platform === 'win32' ? tool.commands.win32 : tool.commands.unix;
  }

  /** Whether an id has the shape the manager uses. */
  idFits(manager: PackageManager, id: string): boolean {
    return ID_SHAPES[manager].test(id);
  }
}
