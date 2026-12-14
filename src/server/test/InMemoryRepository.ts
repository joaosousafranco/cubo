import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../domain/models/shared/failures/StorageFailure';
import type { Identified, Repository } from '../domain/ports/Repository';

type Operation = 'list' | 'get' | 'save' | 'remove';

export class InMemoryRepository<T extends Identified> implements Repository<T> {
  private readonly items = new Map<string, T>();
  private readonly failures = new Map<Operation, StorageFailure>();

  constructor(initial: readonly T[] = []) {
    for (const item of initial) {
      this.items.set(item.id, item);
    }
  }

  failOn(operation: Operation, failure: StorageFailure): void {
    this.failures.set(operation, failure);
  }

  async list(): Promise<Result<readonly T[], StorageFailure>> {
    return this.run('list', () => [...this.items.values()]);
  }

  async get(id: string): Promise<Result<T | undefined, StorageFailure>> {
    return this.run('get', () => this.items.get(id));
  }

  async save(item: T): Promise<Result<void, StorageFailure>> {
    return this.run('save', () => {
      this.items.set(item.id, item);
    });
  }

  async remove(id: string): Promise<Result<void, StorageFailure>> {
    return this.run('remove', () => {
      this.items.delete(id);
    });
  }

  all(): T[] {
    return [...this.items.values()];
  }

  find(id: string): T | undefined {
    return this.items.get(id);
  }

  private run<R>(operation: Operation, act: () => R): Result<R, StorageFailure> {
    const failure = this.failures.get(operation);
    return failure ? Fail(failure) : Ok(act());
  }
}
