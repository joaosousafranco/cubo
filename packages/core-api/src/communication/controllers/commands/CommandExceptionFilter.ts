import type { CommandResult } from '@cubo/contract/contract/Commands';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';

import { InvalidCommandException } from './InvalidCommandException';

/**
 * Commands answer 200 with `{ ok: false, failure }` when their input is wrong, as every other failed command does: the
 * console reads that envelope and nothing else, so a 400 from `SafeBody` would break it.
 */
@Catch(InvalidCommandException)
export class CommandExceptionFilter implements ExceptionFilter {
  catch(exception: InvalidCommandException, host: ArgumentsHost): void {
    const result: CommandResult = {
      ok: false,
      failure: { name: 'InvalidCommandFailure', message: exception.message },
    };
    host.switchToHttp().getResponse<Response>().status(HttpStatus.OK).json(result);
  }
}
