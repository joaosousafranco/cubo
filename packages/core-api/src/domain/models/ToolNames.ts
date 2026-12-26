import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidToolFailure } from './InvalidToolFailure';

const NAME_SHAPE = /^[a-z0-9][a-z0-9+._-]{0,39}$/;

/** Checks the name of a tool that is not on the catalogue: it goes into other tasks' prompts, so it is only a short word. */
@Injectable()
export class ToolNames {
  check(name: string): Result<string, InvalidToolFailure> {
    return NAME_SHAPE.test(name)
      ? Ok(name)
      : Fail(
          new InvalidToolFailure(
            'Not a tool name: use up to 40 lower-case letters, digits and . + _ - , starting with a letter or digit.',
            'toolName',
          ),
        );
  }
}
