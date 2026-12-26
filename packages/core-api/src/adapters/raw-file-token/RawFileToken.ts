import { randomBytes } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import type { RawToken } from '../../domain/ports/RawToken';

/**
 * The token raw files carry in their address, new at every office start and kept only in memory. It opens `GET`/`HEAD`
 * `/api/raw/<token>/…` and nothing else: the office's own token stays out of every address a page can read.
 */
@Injectable()
export class RawFileToken implements RawToken {
  private readonly value = randomBytes(24).toString('base64url');

  token(): string {
    return this.value;
  }
}
