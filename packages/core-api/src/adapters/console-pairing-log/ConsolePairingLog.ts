import { CustomLogger } from '@jsfsi-core/ts-nestjs';
import { Injectable } from '@nestjs/common';

import { PairingLog } from '../../domain/ports/PairingLog';

@Injectable()
export class ConsolePairingLog extends PairingLog {
  private readonly logger = new CustomLogger(ConsolePairingLog.name);

  codeReused(): void {
    this.logger.warn(
      'A console link was opened a second time: the console it paired no longer has access. Open a new link.',
    );
  }
}
