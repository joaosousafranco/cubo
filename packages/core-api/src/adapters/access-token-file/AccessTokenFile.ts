import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';

const TOKEN = /^[A-Za-z0-9_-]{32,}$/;

/** The office's access token in `<data>/global/token`: the stored one when it is strong enough, else a new one, stored. */
@Injectable()
export class AccessTokenFile {
  private readonly path: string;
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
    const stored = (await readFile(this.path, 'utf8').catch(() => '')).trim();
    if (TOKEN.test(stored)) return stored;
    const token = randomBytes(24).toString('base64url');
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    await writeFile(this.path, token, { mode: 0o600 });
    return token;
  }
}
