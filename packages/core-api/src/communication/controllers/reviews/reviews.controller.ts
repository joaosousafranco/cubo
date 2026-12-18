import type { CommandResult } from '@cubo/contract/contract/Commands';
import { Ok } from '@jsfsi-core/ts-crossplatform';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ReviewDesk } from '../../../domain/services/review-desk/ReviewDesk';
import { Command, CommandsController } from '../commands/command.decorator';
import { commandResult } from '../commands/commands.mappers';

@CommandsController()
export class ReviewsController {
  constructor(private readonly review: ReviewDesk) {}

  @Command('reviews.follow')
  async follow(): Promise<CommandResult> {
    return commandResult(Ok(await this.review.follow()));
  }
}
