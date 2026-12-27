import { open, stat } from 'node:fs/promises';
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

/** The most of a file the office reads: files in `/etc` are a few lines, so what goes past this is not read. */
export const MAX_READ_BYTES = 1024 * 1024;

/**
 * What the office reads of this system to plan an install: files and the environment, nothing run.
 *
 * The mirrors it trusts are the hosts in the distribution's own source files, `sources.list` included. A line someone added
 * by hand to `sources.list` itself counts as a mirror: that file is the system's own, so a line in it is the administrator's
 * choice. What sits in `sources.list.d` besides the distribution's own files is never read.
 */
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

  /**
   * The addresses of a sources file, in either format: `deb [options] URI suite…` lines, and the `URIs:` field of each
   * deb822 stanza, with its indented continuation lines. A stanza with `Enabled:` no, false, 0, off or disable, in any case, is off, so it names no mirror.
   */
  private urisOf(text: string): readonly string[] {
    return text
      .split(/\r?\n[ \t]*\r?\n/)
      .filter((stanza) => !/^Enabled:[ \t]*(?:no|false|0|off|disable)[ \t]*$/im.test(stanza))
      .flatMap((stanza) => [...this.fieldUris(stanza), ...this.lineUris(stanza)]);
  }

  private fieldUris(stanza: string): string[] {
    const uris: string[] = [];
    let inField = false;
    for (const line of stanza.split(/\r?\n/)) {
      const field = /^URIs:/i.test(line);
      const continued = inField && /^[ \t]/.test(line) && !line.trim().startsWith('#');
      inField = field || (inField && /^[ \t]/.test(line));
      const value = field ? line.slice(line.indexOf(':') + 1) : continued ? line : '';
      uris.push(...value.split(/\s+/).filter((word) => word !== ''));
    }
    return uris;
  }

  private lineUris(stanza: string): string[] {
    return stanza.split(/\r?\n/).flatMap((line) => {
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

  /** The start of a file, up to `MAX_READ_BYTES`; when it is longer, only whole lines of it, never half of one. */
  private async read(path: string): Promise<string | undefined> {
    const file = await open(path, 'r').catch(() => undefined);
    if (!file) return undefined;
    try {
      const buffer = Buffer.alloc(MAX_READ_BYTES + 1);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      const text = buffer.subarray(0, Math.min(bytesRead, MAX_READ_BYTES)).toString('utf8');
      return bytesRead <= MAX_READ_BYTES ? text : text.slice(0, text.lastIndexOf('\n') + 1);
    } catch {
      return undefined;
    } finally {
      await file.close();
    }
  }

  private async isFile(path: string): Promise<boolean> {
    return stat(path).then(
      (info) => info.isFile(),
      () => false,
    );
  }
}
