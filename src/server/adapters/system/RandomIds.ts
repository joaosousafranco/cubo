import { randomUUID } from 'node:crypto';

import type { IdGenerator } from '../../domain/ports/System';

export class RandomIds implements IdGenerator {
  newId(): string {
    return randomUUID();
  }
}
