import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Response } from 'express';

import { FROM_CONSOLE } from './ConsoleKeyGuard';

/** Whether the request came from a paired console: a message that did not is marked in the transcript. */
export const FromConsole = createParamDecorator(
  (_data: unknown, context: ExecutionContext): boolean =>
    context.switchToHttp().getResponse<Response>().locals[FROM_CONSOLE] === true,
);
