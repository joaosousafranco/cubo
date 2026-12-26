import { EVENT_SIGNATURE_WINDOW_MS } from '@cubo/contract/kernel/EventSources';
import { mock } from '@jsfsi-core/ts-crossplatform';

import { NodeEventSecrets } from '../../../adapters/node-event-secrets/NodeEventSecrets';
import type { Clock } from '../../ports/System';
import { EventSignature } from './EventSignature';

const NOW = '2026-12-26T10:00:00.000Z';
const NOW_SECONDS = Date.parse(NOW) / 1000;
const KEY = 'evk_test-key';
const BODY = Buffer.from('{"type":"issue.opened","id":"e-1"}');

const secrets = new NodeEventSecrets();
const signature = new EventSignature(secrets, mock<Clock>({ now: () => NOW }));

const signed = (timestamp: string, key = KEY, id = 'e-1', body = BODY) => ({
  timestamp,
  signature: `sha256=${secrets.sign(key, Buffer.concat([Buffer.from(`${timestamp}.${id}.`), body]))}`,
});

describe('EventSignature', () => {
  describe('happy path', () => {
    it('holds for the right signature of the timestamp, the id and the body', () => {
      // Arrange
      const proof = signed(String(NOW_SECONDS));

      // Act
      const held = signature.holds(KEY, proof, 'e-1', BODY);

      // Assert
      expect(held).toBe(true);
    });

    it('accepts the hex in capitals and a timestamp with milliseconds', () => {
      // Arrange
      const proof = signed(`${NOW_SECONDS}.250`);

      // Act
      const held = signature.holds(
        KEY,
        { ...proof, signature: `sha256=${proof.signature.slice('sha256='.length).toUpperCase()}` },
        'e-1',
        BODY,
      );

      // Assert
      expect(held).toBe(true);
    });

    it('holds at exactly five minutes from the clock, early or late', () => {
      // Arrange
      const window = EVENT_SIGNATURE_WINDOW_MS / 1000;
      const proofs = [NOW_SECONDS - window, NOW_SECONDS + window].map((seconds) =>
        signed(String(seconds)),
      );

      // Act
      const held = proofs.map((proof) => signature.holds(KEY, proof, 'e-1', BODY));

      // Assert
      expect(held).toEqual([true, true]);
    });
  });

  describe('error handling', () => {
    it.each([
      ['5 minutes and 1 ms early', `${NOW_SECONDS - EVENT_SIGNATURE_WINDOW_MS / 1000 - 0.001}`],
      ['5 minutes and 1 ms late', `${NOW_SECONDS + EVENT_SIGNATURE_WINDOW_MS / 1000 + 0.001}`],
    ])('refuses a timestamp %s', (_name, timestamp) => {
      // Arrange
      const proof = signed(timestamp);

      // Act
      const held = signature.holds(KEY, proof, 'e-1', BODY);

      // Assert
      expect(held).toBe(false);
    });

    it.each([
      [
        'a body that changed',
        (p: ReturnType<typeof signed>) => [p, 'e-1', Buffer.from('{}')] as const,
      ],
      ['an id that changed', (p: ReturnType<typeof signed>) => [p, 'e-2', BODY] as const],
      [
        'a timestamp that changed',
        (p: ReturnType<typeof signed>) =>
          [{ ...p, timestamp: String(NOW_SECONDS + 1) }, 'e-1', BODY] as const,
      ],
      [
        'the header secret used as the key',
        () => [signed(String(NOW_SECONDS), 'evs_secret'), 'e-1', BODY] as const,
      ],
      [
        'no signature',
        (p: ReturnType<typeof signed>) => [{ timestamp: p.timestamp }, 'e-1', BODY] as const,
      ],
      [
        'no timestamp',
        (p: ReturnType<typeof signed>) => [{ signature: p.signature }, 'e-1', BODY] as const,
      ],
      [
        'a signature without its prefix',
        (p: ReturnType<typeof signed>) =>
          [{ ...p, signature: p.signature.replace('sha256=', '') }, 'e-1', BODY] as const,
      ],
      [
        'a timestamp that is not a number of seconds',
        (p: ReturnType<typeof signed>) =>
          [{ ...p, timestamp: '2026-12-26T10:00:00Z' }, 'e-1', BODY] as const,
      ],
    ])('refuses %s', (_name, make) => {
      // Arrange
      const [proof, id, body] = make(signed(String(NOW_SECONDS)));

      // Act
      const held = signature.holds(KEY, proof, id, body);

      // Assert
      expect(held).toBe(false);
    });

    it('refuses everything when the source has no signing key', () => {
      // Arrange
      const proof = signed(String(NOW_SECONDS));

      // Act
      const held = signature.holds(undefined, proof, 'e-1', BODY);

      // Assert
      expect(held).toBe(false);
    });
  });
});
