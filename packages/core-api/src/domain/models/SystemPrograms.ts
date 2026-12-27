import { win32 } from 'node:path';
import { Injectable } from '@nestjs/common';

import type { ProgramEnvironmentVariables } from './ProgramEnvironment';

type Places = {
  readonly darwin?: readonly string[];
  readonly linux?: readonly string[];
};

/** The places each program of the table may be, outside Windows. */
const POSIX_PLACES: Readonly<Record<string, Places>> = {
  brew: {
    darwin: ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'],
    linux: ['/home/linuxbrew/.linuxbrew/bin/brew'],
  },
  pkexec: { linux: ['/usr/bin/pkexec'] },
  pkaction: { linux: ['/usr/bin/pkaction'] },
  'apt-get': { linux: ['/usr/bin/apt-get'] },
  'apt-cache': { linux: ['/usr/bin/apt-cache'] },
  'dpkg-query': { linux: ['/usr/bin/dpkg-query'] },
  hdiutil: { darwin: ['/usr/bin/hdiutil', '/usr/sbin/hdiutil'] },
  codesign: { darwin: ['/usr/bin/codesign', '/usr/sbin/codesign'] },
  spctl: { darwin: ['/usr/bin/spctl', '/usr/sbin/spctl'] },
  pkgutil: { darwin: ['/usr/bin/pkgutil', '/usr/sbin/pkgutil'] },
  'xcode-select': { darwin: ['/usr/bin/xcode-select'] },
};

/** Where under the system folder each Windows program of the table is. */
const WINDOWS_SYSTEM_PLACES: Readonly<Record<string, string>> = {
  msiexec: 'System32\\msiexec.exe',
  reg: 'System32\\reg.exe',
  taskkill: 'System32\\taskkill.exe',
  powershell: 'System32\\WindowsPowerShell\\v1.0\\powershell.exe',
};

/**
 * The package managers and system helpers the office may run, and the only places each may be. A program is never looked
 * up on the `PATH`: a folder an agent can write to, or a `node_modules`, could hold one of the same name that asks for
 * your password and keeps it. A place is checked without running what is there.
 */
@Injectable()
export class SystemPrograms {
  /** Where the program may be on this system, best first; none for a program that is not on the table or not for this system. */
  places(
    program: string,
    platform: NodeJS.Platform,
    env: ProgramEnvironmentVariables,
  ): readonly string[] {
    if (platform === 'win32') return this.windowsPlaces(program, env);
    const places = POSIX_PLACES[program];
    if (!places) return [];
    return (platform === 'darwin' ? places.darwin : places.linux) ?? [];
  }

  /** The first place of the program that is a file, else nothing: the office cannot run it here. */
  async locate(
    program: string,
    platform: NodeJS.Platform,
    env: ProgramEnvironmentVariables,
    isFile: (path: string) => Promise<boolean>,
  ): Promise<string | undefined> {
    for (const place of this.places(program, platform, env)) {
      if (await isFile(place)) return place;
    }
    return undefined;
  }

  private windowsPlaces(program: string, env: ProgramEnvironmentVariables): readonly string[] {
    const system = WINDOWS_SYSTEM_PLACES[program];
    if (system) return [win32.join(this.variable(env, 'SystemRoot') ?? 'C:\\Windows', system)];
    if (program !== 'winget') return [];
    const local = this.variable(env, 'LOCALAPPDATA');
    return local ? [win32.join(local, 'Microsoft\\WindowsApps\\winget.exe')] : [];
  }

  /** A Windows variable, whatever its case. */
  private variable(env: ProgramEnvironmentVariables, name: string): string | undefined {
    const key = Object.keys(env).find((each) => each.toLowerCase() === name.toLowerCase());
    return key ? env[key] : undefined;
  }
}
