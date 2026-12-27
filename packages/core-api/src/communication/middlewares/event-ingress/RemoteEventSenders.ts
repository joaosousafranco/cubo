import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConfigService } from '@nestjs/config';

import { OFFICE_CONFIG_TOKEN, type OfficeConfig } from '../../../app/office-configuration.service';

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', 'localhost', '::1']);

/**
 * Whether event senders on other computers may reach the event path: only when the office listens for remote access
 * (`--host` other than this computer) and the user also switched remote senders on (`--remote-events`). Off, the event path
 * takes this computer's own programs only, whatever else remote access lets in. Even on, only a source that signs takes them.
 */
@Injectable()
export class RemoteEventSenders {
  readonly allowed: boolean;

  constructor(config: ConfigService) {
    const { CUBO_HOST, CUBO_REMOTE_EVENTS } = config.get<OfficeConfig>(OFFICE_CONFIG_TOKEN)!;
    this.allowed = CUBO_REMOTE_EVENTS && !LOOPBACK_ADDRESSES.has(CUBO_HOST);
  }
}
