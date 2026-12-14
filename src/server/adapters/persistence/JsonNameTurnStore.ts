import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import type { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import type { NameTurnStore } from '../../domain/ports/NameTurnStore';
import { JsonFileWriter, readJson } from './JsonFile';

const STORED_TURN = z.object({ next: z.number().int().min(0) });

export class JsonNameTurnStore implements NameTurnStore {
  private readonly writer: JsonFileWriter;

  constructor(private readonly path: string) {
    this.writer = new JsonFileWriter(path);
  }

  async load(): Promise<Result<number | undefined, StorageFailure>> {
    const [content, failure] = await readJson(this.path);
    if (failure) return Fail(failure);
    const parsed = STORED_TURN.safeParse(content);
    return Ok(parsed.success ? parsed.data.next : undefined);
  }

  save(turn: number): Promise<Result<void, StorageFailure>> {
    return this.writer.write({ next: turn });
  }
}
