import type { CommandResult } from '@cubo/contract/contract/Commands';
import { SafeParams } from '@jsfsi-core/ts-nestjs';
import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';

import { CommandNameParams } from '../id-params.schema';

/**
 * Answers a command no controller handles, inside the envelope like every command. It is registered after every command
 * controller, so it only sees the names they leave.
 */
@Controller('api/commands')
export class UnknownCommandController {
  @Post(':name')
  @HttpCode(HttpStatus.OK)
  unknown(@SafeParams(CommandNameParams) { name }: CommandNameParams): CommandResult {
    return {
      ok: false,
      failure: { name: 'UnknownCommandFailure', message: `There is no command called ${name}.` },
    };
  }
}
