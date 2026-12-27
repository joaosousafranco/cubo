import { type Failure, isFailure } from '@jsfsi-core/ts-crossplatform';
import { SafeParams } from '@jsfsi-core/ts-nestjs';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Post,
} from '@nestjs/common';
import { z } from 'zod';

import { EventProposalNotFoundFailure } from '../../../domain/models/EventProposalNotFoundFailure';
import { EventProposalOutdatedFailure } from '../../../domain/models/EventProposalOutdatedFailure';
import { InvalidRepeatFailure } from '../../../domain/models/InvalidRepeatFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventTriggerProposals } from '../../../domain/services/event-trigger-proposals/EventTriggerProposals';
import { NeedsConsoleKey } from '../../middlewares/console-key/needs-console-key.decorator';
import { failureView } from '../commands/commands.mappers';

const ProposalParams = z.object({ id: z.string() });
type ProposalParams = z.infer<typeof ProposalParams>;

/** The event types the user chose; a change needs none, and a trigger with none is refused where it is applied. */
const Approval = z.object({ types: z.array(z.string().trim().min(1)) });

/**
 * What an agent proposed for an automation that starts on events. The user's yes or no is only ever this route, and it
 * needs the paired console's key as well as the office's token: no tool, agent message, desk answer or standing rule
 * reaches it.
 */
@Controller('api/event-trigger-proposals')
export class EventTriggerProposalsController {
  constructor(private readonly proposals: EventTriggerProposals) {}

  /** The user starts the automation on the source's events, of the types they chose, or gives it the change. */
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @NeedsConsoleKey({ when: 'always', command: 'eventTriggerProposals.approve' })
  async approve(
    @SafeParams(ProposalParams) { id }: ProposalParams,
    @Body() body: unknown,
  ): Promise<Record<string, never>> {
    const parsed = Approval.safeParse(body);
    if (!parsed.success) throw new BadRequestException({ name: 'InvalidRequestFailure' });
    const [, failure] = await this.proposals.approve(id, parsed.data.types);
    return this.settled(failure);
  }

  /** The user says no: the automation stays as it is. */
  @Post(':id/decline')
  @HttpCode(HttpStatus.OK)
  @NeedsConsoleKey({ when: 'always', command: 'eventTriggerProposals.decline' })
  async decline(
    @SafeParams(ProposalParams) { id }: ProposalParams,
  ): Promise<Record<string, never>> {
    const [, failure] = await this.proposals.decline(id);
    return this.settled(failure);
  }

  private settled(failure: Failure | undefined): Record<string, never> {
    if (!failure) return {};
    if (isFailure(EventProposalNotFoundFailure)(failure))
      throw new NotFoundException(failureView(failure));
    if (isFailure(EventProposalOutdatedFailure)(failure))
      throw new ConflictException(failureView(failure));
    if (isFailure(InvalidRepeatFailure)(failure))
      throw new BadRequestException(failureView(failure));
    throw failure;
  }
}
