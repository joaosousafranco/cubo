import { EVENT_SIGNATURE_WINDOW_MS } from '@cubo/contract/kernel/EventSources';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSecrets } from '../../ports/EventSecrets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';

/** What a signed event carries besides its body: the two headers' values, as the sender wrote them. */
export type EventProof = {
  readonly timestamp?: string | undefined;
  readonly signature?: string | undefined;
};

const TIMESTAMP = /^\d{1,12}(\.\d{1,3})?$/;
const SIGNATURE = /^sha256=([0-9a-f]{64})$/i;

/**
 * Whether an event was signed with a source's signing key: HMAC-SHA256 of `timestamp.id.body`, `timestamp` being the
 * seconds since 1970 the sender wrote in `X-Event-Timestamp` (up to three decimals) and `id` the event's own id. A
 * signature of another time than the office's clock, five minutes either way, is refused, so a captured event cannot be
 * sent again later with its signature.
 */
@Injectable()
export class EventSignature {
  constructor(
    private readonly secrets: EventSecrets,
    private readonly clock: Clock,
  ) {}

  holds(key: string | undefined, proof: EventProof, eventId: string, raw: Buffer): boolean {
    if (!key || proof.timestamp === undefined || proof.signature === undefined) return false;
    if (!TIMESTAMP.test(proof.timestamp)) return false;
    const presented = SIGNATURE.exec(proof.signature)?.[1];
    if (!presented) return false;
    const away = Math.round(
      Math.abs(Date.parse(this.clock.now()) - Number(proof.timestamp) * 1000),
    );
    if (away > EVENT_SIGNATURE_WINDOW_MS) return false;
    const message = Buffer.concat([Buffer.from(`${proof.timestamp}.${eventId}.`, 'utf8'), raw]);
    return this.secrets.same(this.secrets.sign(key, message), presented.toLowerCase());
  }
}
