import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

import type { ProgramEnvironmentVariables } from '../../domain/models/ProgramEnvironment';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SystemPrograms } from '../../domain/models/SystemPrograms';
import type { InstallHost } from '../../domain/ports/InstallHost';

/**
 * The files the mirror list is read from, relative to the system's `/etc/apt`: the distribution's own source files, and
 * never what else sits in `sources.list.d`, where a repository added by hand or by a package lives.
 */
export const APT_SOURCE_FILES: readonly string[] = [
  'sources.list',
  'sources.list.d/ubuntu.sources',
  'sources.list.d/debian.sources',
];

/** What the office reads of this system to plan an install: files and the environment, nothing run. */
@Injectable()
export class NodeInstallHost implements InstallHost {
  protected readonly platform: NodeJS.Platform = process.platform;
  protected readonly env: ProgramEnvironmentVariables = process.env;
  protected readonly aptFolder: string = '/etc/apt';
  protected readonly osReleaseFiles: readonly string[] = ['/etc/os-release', '/usr/lib/os-release'];

  constructor(private readonly programs: SystemPrograms) {}

  hasDesktopSession(): boolean {
    return Boolean(this.env.DISPLAY || this.env.WAYLAND_DISPLAY);
  }

  hasProgram(program: string): Promise<boolean> {
    return this.programs
      .locate(program, this.platform, this.env, (path) => this.isFile(path))
      .then((place) => place !== undefined);
  }

  async aptMirrorHosts(): Promise<readonly string[]> {
    const hosts = new Set<string>();
    for (const file of APT_SOURCE_FILES) {
      const text = await this.read(join(this.aptFolder, file));
      for (const uri of this.urisOf(text ?? '')) {
        const host = this.hostOf(uri);
        if (host) hosts.add(host);
      }
    }
    return [...hosts];
  }

  async osRelease(): Promise<string | undefined> {
    for (const file of this.osReleaseFiles) {
      const text = await this.read(file);
      if (text !== undefined) return text;
    }
    return undefined;
  }

  /** The addresses of a sources file, in either format: `deb [options] URI suite…` lines, and `URIs:` fields. */
  private urisOf(text: string): readonly string[] {
    return text.split(/\r?\n/).flatMap((line) => {
      const field = /^URIs:\s*(.+)$/i.exec(line);
      if (field?.[1]) return field[1].split(/\s+/);
      const one = /^\s*deb(?:\s+\[[^\]]*\])?\s+(\S+)/.exec(line);
      return one?.[1] ? [one[1]] : [];
    });
  }

  /** The host of a remote address; none for a local one (`file:`, `cdrom:`) or text that is not an address. */
  private hostOf(uri: string): string | undefined {
    try {
      const url = new URL(uri);
      return url.protocol === 'http:' || url.protocol === 'https:'
        ? url.hostname.toLowerCase()
        : undefined;
    } catch {
      return undefined;
    }
  }

  private async read(path: string): Promise<string | undefined> {
    return readFile(path, 'utf8').catch(() => undefined);
  }

  private async isFile(path: string): Promise<boolean> {
    return stat(path).then(
      (info) => info.isFile(),
      () => false,
    );
  }
}
