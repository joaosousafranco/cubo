import type { AgentActivity, Usage } from '@cubo/contract/kernel/AgentActivity';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Compaction, type CompactionRecord } from '@cubo/contract/kernel/Compaction';
import { Injectable } from '@nestjs/common';

/** What the office knows of a session's context: its size, whether it compacts now, and its latest compactions. */
export type SessionContext = {
  readonly usage?: Usage;
  readonly compacting?: true;
  readonly compactions?: readonly CompactionRecord[];
};

/** The context of the sessions the office keeps in memory, such as floor chats and workshops, by their id. */
@Injectable()
export class SessionContexts {
  constructor(private readonly compaction: Compaction) {}

  private readonly contexts = new Map<string, SessionContext>();

  of(id: string): SessionContext {
    return this.contexts.get(id) ?? {};
  }

  /** Keeps what a context activity says; false for any other activity. */
  apply(id: string, activity: AgentActivity): boolean {
    const context = this.of(id);
    switch (activity.type) {
      case 'usage':
        this.contexts.set(id, { ...context, usage: activity.usage });
        return true;
      case 'compacting': {
        const { compacting: _compacting, ...rest } = context;
        this.contexts.set(id, activity.active ? { ...rest, compacting: true } : rest);
        return true;
      }
      case 'compaction':
        this.contexts.set(id, {
          ...context,
          compactions: this.compaction.keepCompaction(context.compactions, activity.record),
        });
        return true;
      default:
        return false;
    }
  }

  /** The session closed: nothing compacts it any more. */
  closed(id: string): void {
    const { compacting: _compacting, ...rest } = this.of(id);
    this.contexts.set(id, rest);
  }

  /** The session opened without its conversation: the size it reported is gone. */
  startedOver(id: string): void {
    const { usage: _usage, ...rest } = this.of(id);
    this.contexts.set(id, rest);
  }

  remove(id: string): void {
    this.contexts.delete(id);
  }
}
