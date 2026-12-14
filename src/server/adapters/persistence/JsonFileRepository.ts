import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import type { Identified, Repository } from '../../domain/ports/Repository';
import { JsonFileWriter, readJson } from './JsonFile';

export class JsonFileRepository<T extends Identified> implements Repository<T> {
  private loading: Promise<Result<Map<string, T>, StorageFailure>> | undefined;
  private readonly writer: JsonFileWriter;

  constructor(private readonly path: string) {
    this.writer = new JsonFileWriter(path);
  }

  async list(): Promise<Result<readonly T[], StorageFailure>> {
    const [items, failure] = await this.loaded();
    return failure ? Fail(failure) : Ok([...items.values()]);
  }

  async get(id: string): Promise<Result<T | undefined, StorageFailure>> {
    const [items, failure] = await this.loaded();
    return failure ? Fail(failure) : Ok(items.get(id));
  }

  async save(item: T): Promise<Result<void, StorageFailure>> {
    const [items, failure] = await this.loaded();
    if (failure) return Fail(failure);
    items.set(item.id, item);
    return this.writer.write([...items.values()]);
  }

  async remove(id: string): Promise<Result<void, StorageFailure>> {
    const [items, failure] = await this.loaded();
    if (failure) return Fail(failure);
    items.delete(id);
    return this.writer.write([...items.values()]);
  }

  private loaded(): Promise<Result<Map<string, T>, StorageFailure>> {
    this.loading ??= this.load().then((result) => {
      if (result[1]) this.loading = undefined;
      return result;
    });
    return this.loading;
  }

  private async load(): Promise<Result<Map<string, T>, StorageFailure>> {
    const [content, failure] = await readJson(this.path);
    if (failure) return Fail(failure);
    if (content !== undefined && !Array.isArray(content)) {
      return Fail(new StorageFailure(new Error(`${this.path} does not hold a list.`)));
    }
    return Ok(new Map((content ?? []).map((item: T) => [item.id, item])));
  }
}
