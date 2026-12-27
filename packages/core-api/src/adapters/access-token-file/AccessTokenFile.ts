import { randomBytes } from 'node:crypto';
import { link, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';

const TOKEN = /^[A-Za-z0-9_-]{32,}$/;

/**
 * The office's access token in `<data>/global/token`: the stored one when it is strong enough, else a new one, stored.
 * With no file there it is created exclusively and whole, so two offices starting at once agree on one token and neither
 * reads a half-written one.
 */
@Injectable()
export class AccessTokenFile {
  protected readonly path: string;
  private loading: Promise<string> | undefined;

  constructor(folder: OfficeDataFolder) {
    this.path = folder.globalPath('token');
  }

  /** The token, read or made once. */
  token(): Promise<string> {
    this.loading ??= this.loadOrCreate();
    return this.loading;
  }

  private async loadOrCreate(): Promise<string> {
    const stored = await this.read();
    if (stored !== undefined && TOKEN.test(stored)) return stored;
    const token = randomBytes(24).toString('base64url');
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    return stored === undefined ? this.create(token) : this.replace(token);
  }

  private async create(token: string): Promise<string> {
    try {
      await this.createExclusively(token);
      return token;
    } catch {
      // Another process made it first: its token is the one to use, unless it is too weak to be one.
      const raced = await this.read();
      return raced !== undefined && TOKEN.test(raced) ? raced : this.replace(token);
    }
  }

  /**
   * Writes the content aside and links it into place, so the file is never there half-written; a file system that cannot
   * link gets it created in place. Fails when the file is already there.
   */
  private async createExclusively(content: string): Promise<void> {
    const aside = `${this.path}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      await writeFile(aside, content, { flag: 'wx', mode: 0o600 });
      try {
        await this.link(aside, this.path);
      } catch {
        // Also when the file is there already: `wx` then refuses, as the link did.
        await writeFile(this.path, content, { flag: 'wx', mode: 0o600 });
      }
    } finally {
      await rm(aside, { force: true });
    }
  }

  protected link(from: string, to: string): Promise<void> {
    return link(from, to);
  }

  private async replace(token: string): Promise<string> {
    await writeFile(this.path, token, { mode: 0o600 });
    return token;
  }

  /** What the file holds; nothing when it cannot be read. */
  protected read(): Promise<string | undefined> {
    return readFile(this.path, 'utf8').then(
      (text) => text.trim(),
      () => undefined,
    );
  }
}
