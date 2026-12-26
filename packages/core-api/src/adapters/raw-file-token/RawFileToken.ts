import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { RawToken } from '../../domain/ports/RawToken';

/**
 * The tokens raw files carry in their address, one for each workspace of each floor: a keyed hash of the two ids under a
 * secret that is new at every office start and kept only in memory. A token opens `GET`/`HEAD`
 * `/api/raw/<token>/<floor>/<workspace>/…` for its own workspace and nothing else: the office's own token stays out of
 * every address a page can read.
 */
@Injectable()
export class RawFileToken extends RawToken {
  private readonly secret = randomBytes(32);

  tokenFor(floorId: string, workspaceId: string): string {
    return createHmac('sha256', this.secret)
      .update(JSON.stringify([floorId, workspaceId]))
      .digest('base64url');
  }

  accepts(token: string, floorId: string, workspaceId: string): boolean {
    const presented = Buffer.from(token);
    const expected = Buffer.from(this.tokenFor(floorId, workspaceId));
    return presented.length === expected.length && timingSafeEqual(presented, expected);
  }
}
