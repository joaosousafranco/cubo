import { Injectable } from '@nestjs/common';

/** A process's environment as Node gives it: any variable may be missing. */
export type ProgramEnvironmentVariables = Readonly<Record<string, string | undefined>>;

/** What the office passes to a program, and nothing else. */
export type ProgramVariables = Readonly<Record<string, string>>;

const POSIX_PASSED = ['HOME', 'TMPDIR'] as const;
const WINDOWS_PASSED = [
  'SystemRoot',
  'windir',
  'TEMP',
  'TMP',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'LOCALAPPDATA',
  'APPDATA',
  'ProgramData',
  'ProgramFiles',
  'ProgramFiles(x86)',
] as const;
const SYSTEM_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
/**
 * The managers' own switches to never ask a question and never update themselves first, and Homebrew's to leave alone
 * what the install does not need: after an install it would otherwise clean old versions and remove unused packages.
 * An approved tool that is there already, in an older version, also stays as it is.
 */
const NON_INTERACTIVE: ProgramVariables = {
  HOMEBREW_NO_AUTO_UPDATE: '1',
  HOMEBREW_NO_INSTALL_CLEANUP: '1',
  HOMEBREW_NO_AUTOREMOVE: '1',
  HOMEBREW_NO_INSTALL_UPGRADE: '1',
  DEBIAN_FRONTEND: 'noninteractive',
};

/**
 * The environment of every program the office runs for tools: built from an allowlist, so nothing that changes what a
 * program loads (`DYLD_*`, `LD_*`, `NODE_OPTIONS`, `BASH_ENV`), trusts (`*_CA_*`), reaches (proxies) or holds (tokens,
 * `HOMEBREW_*`) goes along from the office's own environment.
 */
@Injectable()
export class ProgramEnvironment {
  /** For a package manager or a system helper: `PATH` is the system's own folders, never the office's. */
  forSystemProgram(env: ProgramEnvironmentVariables, platform: NodeJS.Platform): ProgramVariables {
    const root = this.variable(env, 'SystemRoot', 'win32') ?? 'C:\\Windows';
    const path = platform === 'win32' ? `${root}\\System32;${root}` : SYSTEM_PATH;
    return { ...this.base(env, platform), ...NON_INTERACTIVE, PATH: path };
  }

  /**
   * For a tool asked its version: the office's own `PATH` (and, on Windows, `PATHEXT`), because a tool finds the
   * interpreter or helper it needs there, as it does when an agent runs it.
   */
  forTool(env: ProgramEnvironmentVariables, platform: NodeJS.Platform): ProgramVariables {
    const path = this.variable(env, 'PATH', platform);
    const extensions = platform === 'win32' ? this.variable(env, 'PATHEXT', platform) : undefined;
    return {
      ...this.base(env, platform),
      ...(extensions ? { PATHEXT: extensions } : {}),
      ...(path ? { PATH: path } : {}),
    };
  }

  private base(env: ProgramEnvironmentVariables, platform: NodeJS.Platform): ProgramVariables {
    const names = platform === 'win32' ? WINDOWS_PASSED : POSIX_PASSED;
    const passed: Record<string, string> = {};
    for (const name of names) {
      const value = this.variable(env, name, platform);
      if (value !== undefined) passed[name] = value;
    }
    return { ...passed, LANG: 'C' };
  }

  /** A variable's value; on Windows, whatever the case of its name. */
  private variable(
    env: ProgramEnvironmentVariables,
    name: string,
    platform: NodeJS.Platform,
  ): string | undefined {
    if (platform !== 'win32') return env[name];
    const key = Object.keys(env).find((each) => each.toLowerCase() === name.toLowerCase());
    return key ? env[key] : undefined;
  }
}
