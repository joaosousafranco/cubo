import { createHash } from 'node:crypto';

import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

import { FixedClock, TEST_NOW } from '../../../../test/TestSystem';
import { PairingFailure } from '../../models/PairingFailure';
import type { PairingLog } from '../../ports/PairingLog';
import { RandomSecrets } from '../../ports/RandomSecrets';
import type { TextDigest } from '../../ports/System';
import {
  ConsolePairing,
  LAUNCH_CODE_TTL_MS,
  MAX_CONSOLE_KEYS,
  MAX_LAUNCH_CODES,
  PAIRING_FAILURES_PER_MINUTE,
} from './ConsolePairing';

/** Secrets that count: secret-1, secret-2, … */
class CountingSecrets extends RandomSecrets {
  private count = 0;

  bytes(): string {
    this.count += 1;
    return `secret-${this.count}`;
  }
}

/** A one-way digest, so a held digest never contains what it was made of. */
class HashedDigest implements TextDigest {
  digest(text: string): string {
    return createHash('sha256').update(text).digest('hex');
  }
}

class InspectedPairing extends ConsolePairing {
  held(): string {
    return JSON.stringify([...this.codes], (_name, value) => value) + [...this.keys].join(',');
  }
}

function pairing() {
  const clock = new FixedClock();
  const reused: string[] = [];
  const log: PairingLog = { codeReused: () => void reused.push('reused') };
  const office = new InspectedPairing(clock, new CountingSecrets(), new HashedDigest(), log);
  const later = (ms: number) => clock.set(new Date(Date.parse(TEST_NOW) + ms).toISOString());
  return { office, later, reused };
}

describe('ConsolePairing', () => {
  describe('happy path', () => {
    it('swaps a code for a key once, and holds that key', () => {
      // Arrange
      const { office } = pairing();
      const code = office.mintCode();

      // Act
      const result = office.exchange(code);

      // Assert
      expect({ result, holds: office.holds('secret-2'), other: office.holds('secret-9') }).toEqual({
        result: Ok({ key: 'secret-2' }),
        holds: true,
        other: false,
      });
    });

    it('accepts a code one millisecond before its time is up and refuses it at the end', () => {
      // Arrange
      const { office, later } = pairing();
      const inTime = office.mintCode();
      const late = office.mintCode();

      // Act
      later(LAUNCH_CODE_TTL_MS - 1);
      const accepted = office.exchange(inTime);
      later(LAUNCH_CODE_TTL_MS);
      const refused = office.exchange(late);

      // Assert
      expect({ accepted: accepted[1], refused }).toEqual({
        accepted: undefined,
        refused: Fail(new PairingFailure('expired')),
      });
    });

    it('holds no key that was never made, and none when asked about none', () => {
      // Arrange
      const { office } = pairing();

      // Act
      const held = [office.holds(undefined), office.holds('')];

      // Assert
      expect(held).toEqual([false, false]);
    });

    it('drops the oldest code when more than the most are held', () => {
      // Arrange
      const { office } = pairing();
      const codes = Array.from({ length: MAX_LAUNCH_CODES + 1 }, () => office.mintCode());

      // Act
      const results = [office.exchange(codes[0] ?? ''), office.exchange(codes[1] ?? '')];

      // Assert
      expect(results.map(([, failure]) => failure?.reason)).toEqual(['unknown', undefined]);
    });

    it('drops the oldest key when more than the most are held', () => {
      // Arrange
      const { office } = pairing();
      const keys = Array.from({ length: MAX_CONSOLE_KEYS + 1 }, () => {
        const [paired] = office.exchange(office.mintCode());
        return paired?.key ?? '';
      });

      // Act
      const held = keys.map((key) => office.holds(key));

      // Assert
      expect(held).toEqual([false, ...Array.from({ length: MAX_CONSOLE_KEYS }, () => true)]);
    });

    it('hears an unknown code again a minute after the failures', () => {
      // Arrange
      const { office, later } = pairing();
      for (let tries = 0; tries < PAIRING_FAILURES_PER_MINUTE; tries++) office.exchange('wrong');
      const blocked = office.exchange('wrong');

      // Act
      later(60_000);
      const again = office.exchange('wrong');

      // Assert
      expect({ blocked, again }).toEqual({
        blocked: Fail(new PairingFailure('too-many')),
        again: Fail(new PairingFailure('unknown')),
      });
    });

    it('swaps a code it made while it refuses unknown ones, so wrong codes cannot lock the person out', () => {
      // Arrange
      const { office } = pairing();
      for (let tries = 0; tries < PAIRING_FAILURES_PER_MINUTE; tries++) office.exchange('wrong');
      const code = office.mintCode();

      // Act
      const result = office.exchange(code);

      // Assert
      expect(result[1]).toBeUndefined();
    });

    it('holds only digests, never a plain code or key', () => {
      // Arrange
      const { office } = pairing();
      const code = office.mintCode();
      const [paired] = office.exchange(code);

      // Act
      const held = office.held();

      // Assert
      expect({
        code: held.includes(code),
        key: held.includes(paired?.key ?? ''),
        digests: held.includes(new HashedDigest().digest(code)),
      }).toEqual({ code: false, key: false, digests: true });
    });
  });

  describe('error handling', () => {
    it('refuses a code it never made', () => {
      // Arrange
      const { office } = pairing();

      // Act
      const result = office.exchange('nope');

      // Assert
      expect(result).toEqual(Fail(new PairingFailure('unknown')));
    });

    it('refuses a code used a second time, and the first key stops being held', () => {
      // Arrange
      const { office, reused } = pairing();
      const code = office.mintCode();
      const [first] = office.exchange(code);

      // Act
      const second = office.exchange(code);

      // Assert
      expect({ second, holds: office.holds(first?.key), reused }).toEqual({
        second: Fail(new PairingFailure('used')),
        holds: false,
        reused: ['reused'],
      });
    });

    it('revokes the key of a used code shown again after its time is up, even while wrong codes are being refused', () => {
      // Arrange
      const { office, later, reused } = pairing();
      const code = office.mintCode();
      const [first] = office.exchange(code);
      for (let tries = 0; tries < PAIRING_FAILURES_PER_MINUTE; tries++) office.exchange('wrong');

      // Act
      later(LAUNCH_CODE_TTL_MS);
      const second = office.exchange(code);

      // Assert
      expect({ second, holds: office.holds(first?.key), reused }).toEqual({
        second: Fail(new PairingFailure('used')),
        holds: false,
        reused: ['reused'],
      });
    });

    it('refuses the next unknown code after too many failures in a minute, for any caller', () => {
      // Arrange
      const { office, later } = pairing();
      for (let tries = 0; tries < PAIRING_FAILURES_PER_MINUTE; tries++) office.exchange('wrong');

      // Act
      later(59_999);
      const result = office.exchange('guess');

      // Assert
      expect(result).toEqual(Fail(new PairingFailure('too-many')));
    });
  });
});
