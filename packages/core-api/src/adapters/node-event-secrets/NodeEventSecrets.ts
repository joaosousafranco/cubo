import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { EVENT_SECRET_PREFIX, EVENT_SIGNING_KEY_PREFIX } from '@cubo/contract/kernel/EventSources';
import { Injectable } from '@nestjs/common';
import type { EventSecrets } from '../../domain/ports/EventSecrets';

@Injectable()
export class NodeEventSecrets implements EventSecrets {
  newSecret(): string {
    return `${EVENT_SECRET_PREFIX}${randomBytes(32).toString('base64url')}`;
  }

  newSigningKey(): string {
    return `${EVENT_SIGNING_KEY_PREFIX}${randomBytes(32).toString('base64url')}`;
  }

  sign(key: string, message: Buffer): string {
    return createHmac('sha256', key).update(message).digest('hex');
  }

  digest(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }

  same(left: string, right: string): boolean {
    const a = Buffer.from(left);
    const b = Buffer.from(right);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
