import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { PairingFailure } from '../../models/PairingFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PairingLog } from '../../ports/PairingLog';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RandomSecrets } from '../../ports/RandomSecrets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, TextDigest } from '../../ports/System';

/** How long a launch code opens a console, and so how long a link printed in a terminal stays useful. */
export const LAUNCH_CODE_TTL_MS = 120_000;
export const MAX_LAUNCH_CODES = 10;
export const MAX_CONSOLE_KEYS = 20;
export const PAIRING_FAILURES_PER_MINUTE = 10;
const FAILURE_WINDOW_MS = 60_000;
const SECRET_BYTES = 32;

type LaunchCode = { readonly expiresAt: number; keyDigest?: string };

/**
 * How a browser becomes the office's console. The office makes a launch code for a link (single use, short lived); the
 * console swaps it for a console key, which approval commands will ask for. Only digests are held, in memory: a restart
 * ends every pairing, and a dump of this memory holds neither a code nor a key.
 */
@Injectable()
export class ConsolePairing {
  protected readonly codes = new Map<string, LaunchCode>();
  protected readonly keys = new Set<string>();
  private failures: number[] = [];

  constructor(
    private readonly clock: Clock,
    private readonly secrets: RandomSecrets,
    private readonly digests: TextDigest,
    private readonly log: PairingLog,
  ) {}

  /** A new launch code, good once for `LAUNCH_CODE_TTL_MS`. A code beyond `MAX_LAUNCH_CODES` drops the oldest. */
  mintCode(): string {
    const code = this.secrets.bytes(SECRET_BYTES);
    this.codes.set(this.digests.digest(code), { expiresAt: this.now() + LAUNCH_CODE_TTL_MS });
    this.dropOldest(this.codes, MAX_LAUNCH_CODES);
    return code;
  }

  /**
   * Swaps a code for a new console key, and uses the code up. A used code shown again within its time revokes the key it
   * was swapped for: whoever raced the person to the link does not keep what they got.
   */
  exchange(code: string): Result<{ readonly key: string }, PairingFailure> {
    const now = this.now();
    this.failures = this.failures.filter((at) => now - at < FAILURE_WINDOW_MS);
    if (this.failures.length >= PAIRING_FAILURES_PER_MINUTE)
      return Fail(new PairingFailure('too-many'));
    const held = this.codes.get(this.digests.digest(code));
    if (!held) return this.refused('unknown', now);
    if (now >= held.expiresAt) return this.refused('expired', now);
    if (held.keyDigest !== undefined) {
      this.keys.delete(held.keyDigest);
      this.log.codeReused();
      return this.refused('used', now);
    }
    const key = this.secrets.bytes(SECRET_BYTES);
    held.keyDigest = this.digests.digest(key);
    this.keys.add(held.keyDigest);
    this.dropOldest(this.keys, MAX_CONSOLE_KEYS);
    return Ok({ key });
  }

  /** Whether a key is one this office made and still holds. */
  holds(key: string | undefined): boolean {
    return key !== undefined && this.keys.has(this.digests.digest(key));
  }

  private refused(
    reason: 'unknown' | 'expired' | 'used',
    now: number,
  ): Result<{ readonly key: string }, PairingFailure> {
    this.failures.push(now);
    return Fail(new PairingFailure(reason));
  }

  private dropOldest(
    held: {
      readonly size: number;
      keys(): IterableIterator<string>;
      delete(item: string): boolean;
    },
    most: number,
  ): void {
    for (const oldest of held.keys()) {
      if (held.size <= most) return;
      held.delete(oldest);
    }
  }

  private now(): number {
    return Date.parse(this.clock.now());
  }
}
