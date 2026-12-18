// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Transcript } from '@cubo/contract/kernel/Transcript';
import { Injectable } from '@nestjs/common';

import type { IdKind } from '../../models/IdKind';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkshopTranscriptStore } from '../../ports/WorkshopTranscriptStore';
import { TranscriptBook } from '../transcript-book/TranscriptBook';

/** The conversation of a workshop's sessions, kept while the office runs, its entries numbered apart from a task's. */
@Injectable()
export class WorkshopTranscriptBook extends TranscriptBook {
  protected override readonly kind: IdKind = 'workshop-entry';

  constructor(
    store: WorkshopTranscriptStore,
    events: OfficeEvents,
    clock: Clock,
    ids: IdGenerator,
    transcript: Transcript,
  ) {
    super(store, events, clock, ids, transcript);
  }
}
