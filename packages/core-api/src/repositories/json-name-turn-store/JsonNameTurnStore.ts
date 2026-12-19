import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { StorageFailure } from '../../domain/models/StorageFailure';
import type { NameTurnStore } from '../../domain/ports/NameTurnStore';
import { JsonFile } from '../json-file/JsonFile';

const STORED_TURN = z.object({ next: z.number().int().min(0) });

@Injectable()
export class JsonNameTurnStore implements NameTurnStore {
  private readonly file: JsonFile;

  constructor(folder: OfficeDataFolder) {
    this.file = new JsonFile(folder.globalPath('hire-names.json'));
  }

  async load(): Promise<Result<number | undefined, StorageFailure>> {
    const [content, failure] = await this.file.read();
    if (failure) return Fail(failure);
    const parsed = STORED_TURN.safeParse(content);
    return Ok(parsed.success ? parsed.data.next : undefined);
  }

  save(turn: number): Promise<Result<void, StorageFailure>> {
    return this.file.write({ next: turn });
  }
}
