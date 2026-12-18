import type { CommandResult, ParsedCommand } from '@cubo/contract/contract/Commands';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpeechService } from '../../../domain/services/speech-service/SpeechService';
import { Command, CommandInput, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class SpeechController {
  constructor(private readonly speech: SpeechService) {}

  @Command('speech.prepare')
  async prepare(): Promise<CommandResult> {
    return commandResult(await this.speech.prepare());
  }

  @Command('speech.transcribe')
  async transcribe(
    @CommandInput('speech.transcribe') { audio, language }: ParsedCommand<'speech.transcribe'>,
  ): Promise<CommandResult> {
    return commandResult(await this.speech.transcribe(audio, language));
  }
}
