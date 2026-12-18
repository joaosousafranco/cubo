import { Injectable } from '@nestjs/common';

const REFUSED = new Set(['EACCES', 'EPERM']);

/** Tells a file system error that refuses the account the path from any other. */
@Injectable()
export class AccessRefusalCheck {
  /** Whether a file system error code says the account may not use the path. */
  isAccessRefused(code: string): boolean {
    return REFUSED.has(code);
  }
}
