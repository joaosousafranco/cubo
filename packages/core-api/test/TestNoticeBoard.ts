import type { OfficeEvent, OfficeEvents } from '../src/domain/ports/OfficeEvents';
import type { Clock, IdGenerator } from '../src/domain/ports/System';
import { NoticeBoard } from '../src/domain/services/notice-board/NoticeBoard';
import { InMemoryNoticeStore } from './InMemoryNoticeStore';
import type { RecordingEvents } from './TestSystem';

/**
 * The notice board as the office's hub uses it, for tests that compose the office by hand: the services' events reach it
 * first, it keeps the notices each raises (sent out at once), and every event but an announced notice goes on to be recorded.
 */
export class TestNoticeBoard extends NoticeBoard implements OfficeEvents {
  constructor(
    private readonly recorder: RecordingEvents,
    ids: IdGenerator,
    clock: Clock,
    store = new InMemoryNoticeStore(),
  ) {
    super(recorder, store, ids, clock);
  }

  publish(event: OfficeEvent): void {
    for (const notice of this.heard(event)) this.recorder.notice(notice);
    if (event.type !== 'notice') this.recorder.publish(event);
  }
}
