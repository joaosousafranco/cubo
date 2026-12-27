import { randomBytes } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { CustomLogger } from '@jsfsi-core/ts-nestjs';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { StorageFailure } from '../../domain/models/StorageFailure';
import { ProposalKey } from '../../domain/ports/ProposalKey';

const KEY = /^[A-Za-z0-9_-]{43,}$/;

/**
 * The key in `<data>/global/proposal-key`, made on first use from 32 random bytes and readable by its owner only. It is
 * created exclusively and whole, and a file that is there but holds no key is left as it is. It is read with synchronous calls, so
 * the digest of a plan stays a plain function.
 */
@Injectable()
export class ProposalKeyFile extends ProposalKey {
  private readonly logger = new CustomLogger(ProposalKeyFile.name);
  protected readonly path: string;
  private stored: string | undefined;
  private reported = false;

  constructor(folder: OfficeDataFolder) {
    super();
    this.path = folder.globalPath('proposal-key');
  }

  key(): Result<string, StorageFailure> {
    try {
      this.stored ??= this.loadOrCreate();
      return Ok(this.stored);
    } catch (error) {
      this.report();
      return Fail(new StorageFailure(error));
    }
  }

  private loadOrCreate(): string {
    const found = this.read();
    if (found !== undefined) return this.checked(found);
    const created = randomBytes(32).toString('base64url');
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    try {
      this.createExclusively(created);
      return created;
    } catch (error) {
      // Another process made it first: its key is the one to use.
      const raced = this.read();
      if (raced === undefined) throw error;
      return this.checked(raced);
    }
  }

  /**
   * Writes the content aside and links it into place, so the file is never there half-written; a file system that cannot
   * link gets it created in place. Fails when the file is already there.
   */
  private createExclusively(content: string): void {
    const aside = `${this.path}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      writeFileSync(aside, content, { flag: 'wx', mode: 0o600 });
      try {
        this.link(aside, this.path);
      } catch {
        // Also when the file is there already: `wx` then refuses, as the link did.
        writeFileSync(this.path, content, { flag: 'wx', mode: 0o600 });
      }
    } finally {
      rmSync(aside, { force: true });
    }
  }

  protected link(from: string, to: string): void {
    linkSync(from, to);
  }

  private checked(found: string): string {
    if (!KEY.test(found))
      throw new Error(`${this.path} does not hold a key. Delete it to make one.`);
    return found;
  }

  /** What the file holds; nothing when it cannot be read. */
  protected read(): string | undefined {
    try {
      return readFileSync(this.path, 'utf8').trim();
    } catch {
      return undefined;
    }
  }

  /** Said once: every plan and list of secrets asks for the key. */
  private report(): void {
    if (this.reported) return;
    this.reported = true;
    this.logger.warn(`The key of the tool proposals cannot be read or made: check ${this.path}.`);
  }
}
