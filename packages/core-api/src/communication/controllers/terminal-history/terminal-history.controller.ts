import { isFailure } from '@jsfsi-core/ts-crossplatform';
import { SafeParams } from '@jsfsi-core/ts-nestjs';
import { Controller, Get, NotFoundException } from '@nestjs/common';

import type { TerminalHistory } from '../../../domain/models/Terminal';
import { TerminalNotFoundFailure } from '../../../domain/models/TerminalNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorTerminals } from '../../../domain/services/floor-terminals/FloorTerminals';
import { failureView } from '../commands/commands.mappers';
import { TabParams } from '../id-params.schema';

@Controller('api/terminals/:tabId/history')
export class TerminalHistoryController {
  constructor(private readonly terminals: FloorTerminals) {}

  /** What a tab printed before its pane opened; live output follows over the event stream, numbered after it. */
  @Get()
  history(@SafeParams(TabParams) { tabId }: TabParams): TerminalHistory {
    const [history, failure] = this.terminals.history(tabId);
    if (isFailure(TerminalNotFoundFailure)(failure))
      throw new NotFoundException(failureView(failure));
    return history;
  }
}
