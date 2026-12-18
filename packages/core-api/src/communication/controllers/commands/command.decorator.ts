import { COMMANDS, type CommandName } from '@cubo/contract/contract/Commands';
import {
  applyDecorators,
  Controller,
  createParamDecorator,
  type ExecutionContext,
  HttpCode,
  HttpStatus,
  Post,
  UseFilters,
} from '@nestjs/common';
import type { Request } from 'express';

import { CommandExceptionFilter } from './CommandExceptionFilter';
import { InvalidCommandException } from './InvalidCommandException';

/** A controller of one group of commands, all under `POST /api/commands/<name>`. */
export const CommandsController = (): ClassDecorator =>
  applyDecorators(Controller('api/commands'), UseFilters(CommandExceptionFilter));

/** The handler of one command: `POST /api/commands/<name>`, answered 200 whatever the outcome (see `commandResult`). */
export const Command = (name: CommandName): MethodDecorator =>
  applyDecorators(Post(name), HttpCode(HttpStatus.OK));

/**
 * The command's input, parsed with its schema from the contract. This is the documented exception to the `SafeBody` rule:
 * a body that does not match answers 200 with `{ ok: false, failure: { name: 'InvalidCommandFailure', message } }`
 * (through `CommandExceptionFilter`), never a 400, because the console reads every command's answer as that envelope.
 */
export const CommandInput = (name: CommandName): ParameterDecorator =>
  createParamDecorator((_data: unknown, context: ExecutionContext) => {
    const body: unknown = context.switchToHttp().getRequest<Request>().body ?? {};
    const parsed = COMMANDS[name].safeParse(body);
    if (parsed.success) return parsed.data;
    const message = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ');
    throw new InvalidCommandException(message);
  })();
