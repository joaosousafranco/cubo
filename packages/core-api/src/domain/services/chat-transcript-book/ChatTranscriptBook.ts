// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Transcript } from '@cubo/contract/kernel/Transcript';
import { Injectable } from '@nestjs/common';

import type { IdKind } from '../../models/IdKind';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ChatTranscriptStore } from '../../ports/ChatTranscriptStore';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
import { TranscriptBook } from '../transcript-book/TranscriptBook';

/** The conversation of a floor chat's sessions, kept across restarts, its entries numbered apart from a task's. */
@Injectable()
export class ChatTranscriptBook extends TranscriptBook {
  protected override readonly kind: IdKind = 'chat-entry';

  constructor(
    store: ChatTranscriptStore,
    events: OfficeEvents,
    clock: Clock,
    ids: IdGenerator,
    transcript: Transcript,
  ) {
    super(store, events, clock, ids, transcript);
  }
}
