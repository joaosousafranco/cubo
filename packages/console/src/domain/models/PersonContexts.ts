import type {
  FloorChatView,
  OfficeSnapshot,
  StaffMemberView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { Compaction, CompactionRecord } from '@cubo/contract/kernel/Compaction';

import type { OfficeSelectors } from './OfficeSelectors';
import type { PersonContext } from './PersonContext.types';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How full the context of a person's session is, and how the office compacted it. */
export class PersonContexts {
  constructor(
    private readonly selectors: OfficeSelectors,
    private readonly compaction: Compaction,
  ) {}

  /** The floor chat with the person that was active most recently. */
  latestChatOf(snapshot: OfficeSnapshot, staffId: string): FloorChatView | undefined {
    return snapshot.floorChats
      .filter((chat) => chat.staffId === staffId)
      .reduce<FloorChatView | undefined>(
        (latest, chat) => (latest && latest.updatedAt >= chat.updatedAt ? latest : chat),
        undefined,
      );
  }

  /**
   * The context of the session a person is busy in: the task their name card follows, otherwise their most recent floor
   * chat. Nothing when that session has no usage report with a window.
   */
  personContext(snapshot: OfficeSnapshot, person: StaffMemberView): PersonContext | undefined {
    const session =
      this.selectors.currentTaskOf(snapshot, person.id) ??
      this.selectors.helpingOn(snapshot, person.id) ??
      this.latestChatOf(snapshot, person.id);
    const usage = session?.usage;
    const fill = this.compaction.contextFill(usage);
    if (!session || !usage || fill === undefined) return undefined;
    const cache = 'cache' in session ? session.cache : undefined;
    return {
      usage,
      fill,
      tone: this.compaction.fillTone(usage, snapshot.settings.compaction),
      compactions: this.compactionsOf(snapshot, person.id),
      ...(cache ? { cache } : {}),
      compacting: Boolean(session.compacting),
    };
  }

  /**
   * The office's compactions of all a person's sessions, their tasks and floor chats, the oldest first: the session the
   * name card follows changes as their tasks do, the count of how often their context was compacted does not go back.
   */
  private compactionsOf(snapshot: OfficeSnapshot, staffId: string): readonly CompactionRecord[] {
    return [...snapshot.tasks, ...snapshot.floorChats]
      .filter((session) => session.staffId === staffId)
      .flatMap((session) => session.compactions ?? [])
      .sort((a, b) => a.at.localeCompare(b.at));
  }

  /** The context its compactions freed: what each brought it down by, when its harness said. */
  contextFreed(compactions: readonly CompactionRecord[]): number {
    return compactions.reduce(
      (freed, record) => freed + (record.after === undefined ? 0 : record.before - record.after),
      0,
    );
  }

  /** How long ago, in the reader's language: minutes within the hour, hours within the day, days after. */
  agoLabel(ms: number, language: string): string {
    const format = new Intl.RelativeTimeFormat(language, { numeric: 'always' });
    if (ms < HOUR) return format.format(-Math.round(ms / MINUTE), 'minute');
    if (ms < DAY) return format.format(-Math.round(ms / HOUR), 'hour');
    return format.format(-Math.round(ms / DAY), 'day');
  }
}
