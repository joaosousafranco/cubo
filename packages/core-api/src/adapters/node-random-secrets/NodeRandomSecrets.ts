import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';

import { RandomSecrets } from '../../domain/ports/RandomSecrets';

@Injectable()
export class NodeRandomSecrets extends RandomSecrets {
  bytes(count: number): string {
    return randomBytes(count).toString('base64url');
  }
}
