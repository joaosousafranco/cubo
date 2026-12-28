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

  toollessRefused(): void {
    this.logger.warn(
      'The managed settings of this computer refuse a session without tools: until the office restarts, its own questions are asked in a session that asks first, and what it asks for is declined. Rule checks are left to you.',
    );
  }
}
