import { CustomLogger } from '@jsfsi-core/ts-nestjs';
import { Injectable } from '@nestjs/common';

import { type ApprovalRecord, SecurityLog } from '../../domain/ports/SecurityLog';

@Injectable()
export class LoggerSecurityLog extends SecurityLog {
  private readonly logger = new CustomLogger(LoggerSecurityLog.name);

  approval({ command, verdict, by }: ApprovalRecord): void {
    const message = `Approval command ${command}: ${verdict} (${by})`;
    if (verdict === 'refused') this.logger.warn(message);
    else this.logger.log(message);
  }
}
