import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';

import type { IdGenerator } from '../../domain/ports/System';

@Injectable()
export class RandomIds implements IdGenerator {
  newId(): string {
    return randomUUID();
  }
}
