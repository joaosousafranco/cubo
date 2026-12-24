import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import type { TextDigest } from '../../domain/ports/System';

@Injectable()
export class NodeTextDigest implements TextDigest {
  digest(text: string): string {
    return createHash('sha256').update(text).digest('hex');
  }
}
