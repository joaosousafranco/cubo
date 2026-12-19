import type { ScriptText } from '@cubo/contract/contract/OfficeSnapshot';
import { isFailure } from '@jsfsi-core/ts-crossplatform';
import { SafeParams } from '@jsfsi-core/ts-nestjs';
import { Controller, Get, InternalServerErrorException, NotFoundException } from '@nestjs/common';

import { KeptScriptNotFoundFailure } from '../../../domain/models/KeptScriptNotFoundFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { KeptScriptsService } from '../../../domain/services/kept-scripts-service/KeptScriptsService';
import { failureView } from '../commands/commands.mappers';
import { ScriptParams } from '../id-params.schema';

@Controller('api/scripts/:scriptId/text')
export class ScriptTextController {
  constructor(private readonly scripts: KeptScriptsService) {}

  /** A proposal's text as it was proposed, or a kept script's file. */
  @Get()
  async text(@SafeParams(ScriptParams) { scriptId }: ScriptParams): Promise<ScriptText> {
    const [text, failure] = await this.scripts.text(scriptId);
    if (isFailure(KeptScriptNotFoundFailure)(failure)) {
      throw new NotFoundException(failureView(failure));
    }
    if (isFailure(StorageFailure)(failure)) {
      throw new InternalServerErrorException(failureView(failure));
    }
    return { text };
  }
}
