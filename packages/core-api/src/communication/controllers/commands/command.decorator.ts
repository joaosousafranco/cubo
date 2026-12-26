import { COMMAND_APPROVAL } from '@cubo/contract/contract/CommandApproval';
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

import { NeedsConsoleKey } from '../../middlewares/console-key/needs-console-key.decorator';
import { CommandExceptionFilter } from './CommandExceptionFilter';
import { InvalidCommandException } from './InvalidCommandException';

/** A controller of one group of commands, all under `POST /api/commands/<name>`. */
export const CommandsController = (): ClassDecorator =>
  applyDecorators(Controller('api/commands'), UseFilters(CommandExceptionFilter));

/**
 * The handler of one command: `POST /api/commands/<name>`, answered 200 whatever the outcome (see `commandResult`). A
 * command that `COMMAND_APPROVAL` does not call plain also needs the paired console's key.
 */
export const Command = (name: CommandName): MethodDecorator => {
  const approval = COMMAND_APPROVAL[name];
  return applyDecorators(
    Post(name),
    HttpCode(HttpStatus.OK),
    ...(approval === 'plain'
      ? []
      : [NeedsConsoleKey({ when: approval === 'key' ? 'always' : 'sensitive', command: name })]),
  );
};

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
