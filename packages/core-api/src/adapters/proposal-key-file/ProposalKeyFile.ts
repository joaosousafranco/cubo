import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { ProposalKey } from '../../domain/ports/ProposalKey';

const KEY = /^[A-Za-z0-9_-]{43,}$/;

/**
 * The key in `<data>/global/proposal-key`, made on first use from 32 random bytes and readable by its owner only. It is
 * read and written once, with synchronous calls, so the digest of a plan stays a plain function.
 */
@Injectable()
export class ProposalKeyFile extends ProposalKey {
  private readonly path: string;
  private stored: string | undefined;

  constructor(folder: OfficeDataFolder) {
    super();
    this.path = folder.globalPath('proposal-key');
  }

  key(): string {
    this.stored ??= this.loadOrCreate();
    return this.stored;
  }

  private loadOrCreate(): string {
    const found = this.read();
    if (found !== undefined && KEY.test(found)) return found;
    const created = randomBytes(32).toString('base64url');
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    writeFileSync(this.path, created, { mode: 0o600 });
    return created;
  }

  private read(): string | undefined {
    try {
      return readFileSync(this.path, 'utf8').trim();
    } catch {
      return undefined;
    }
  }
}
