import type { CommandResult } from '@cubo/contract/contract/Commands';
import { CONSOLE_KEY_REQUIRED } from '@cubo/contract/kernel/ConsoleKey';
import { ForbiddenException } from '@nestjs/common';

/** The route needs the paired console and the request did not come from one. Answered 403 in the commands' envelope. */
export class ConsoleKeyRequiredException extends ForbiddenException {
  constructor() {
    const result: CommandResult = { ok: false, failure: { name: CONSOLE_KEY_REQUIRED } };
    super(result);
  }
}
