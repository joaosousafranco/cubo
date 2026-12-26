import { CustomLogger } from '@jsfsi-core/ts-nestjs';
import { Injectable } from '@nestjs/common';
import type { EventAudit, EventRefusalLine } from '../../domain/ports/EventAudit';

/** Writes each refused event as one line of JSON, so nothing a sender chose can start a line of its own. */
@Injectable()
export class LoggedEventAudit implements EventAudit {
  private readonly logger = new CustomLogger('EventIngress');

  refused(line: EventRefusalLine): void {
    this.logger.log(JSON.stringify({ event: 'refused', ...line }));
  }
}
