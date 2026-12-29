import type {
  FileDiff,
  MessageActivity,
  NoticeSeverity,
  ToolActivity,
  ToolKind,
  ToolStatus,
} from './AgentActivity';
import type { AttachmentInfo } from './Attachments';
import type { CompactionReason } from './Compaction';
import type { PermissionReview } from './RuleReview';

export const MAX_TOOL_OUTPUT = 20_000;

export type PermissionOutcome = 'allowed' | 'denied' | 'cancelled' | 'auto-allowed' | 'auto-denied';

/** A message to the agent that came from a colleague: the brief of a sub-task, or a sub-task's report to its task. */
export type ColleagueOrigin = { readonly kind: 'brief' | 'report'; readonly name: string };

/** Where a message to the agent came from, when not from the user: a colleague, or the office itself (a nudge it sends). */
export type MessageOrigin = ColleagueOrigin | { readonly kind: 'office' };

export type TranscriptEntry =
  | {
      readonly kind: 'user';
      readonly id: string;
      readonly text: string;
      readonly at: string;
      readonly attachments?: readonly AttachmentInfo[];
      readonly from?: MessageOrigin;
    }
  | {
      readonly kind: 'agent' | 'thought';
      readonly id: string;
      readonly text: string;
      readonly at: string;
      readonly messageId?: string;
    }
  | {
      readonly kind: 'tool';
      readonly id: string;
      readonly title: string;
      readonly toolKind: ToolKind;
      readonly status: ToolStatus;
      readonly output?: string;
      readonly diffs: readonly FileDiff[];
      readonly locations: readonly string[];
      readonly at: string;
    }
  | {
      readonly kind: 'notice';
      readonly id: string;
      readonly severity: NoticeSeverity;
      readonly text: string;
      readonly at: string;
    }
  | {
      /** The office compacted the conversation's context: written by the office, never by the user or the agent. */
      readonly kind: 'compaction';
      readonly id: string;
      readonly at: string;
      readonly reason: CompactionReason;
      readonly before: number;
      readonly after?: number;
      readonly failed?: true;
    }
  | {
      /** A message was sent to this conversation by something other than the paired console: the office marks it, never the sender. */
      readonly kind: 'unpaired';
      readonly id: string;
      readonly at: string;
    }
  | {
      readonly kind: 'permission';
      readonly id: string;
      readonly title: string;
      /** How many more characters the whole title has than the one here. */
      readonly titleCut?: number;
      readonly outcome: PermissionOutcome;
      readonly optionName?: string;
      /** It was a question of the agent's: the option's name is the answer itself. */
      readonly question?: boolean;
      /** The limit the office refused it under. */
      readonly rule?: string;
      /** The sentence of the rule the check named, where `rule` says something else. */
      readonly reviewRule?: string;
      /** Who answered the question for the user: the floor director's name. */
      readonly answeredBy?: string;
      /** The rule reviewer's check of the request, when it had one. */
      readonly review?: PermissionReview;
      readonly at: string;
    };

export type TranscriptChange = {
  readonly entries: readonly TranscriptEntry[];
  readonly changed: readonly TranscriptEntry[];
};

export type EntryContext = { readonly now: string; readonly newId: () => string };

/** How a conversation's transcript changes as its agent's activity and the office's entries arrive. */
export class Transcript {
  appendEntry(entries: readonly TranscriptEntry[], entry: TranscriptEntry): TranscriptChange {
    return { entries: [...entries, entry], changed: [entry] };
  }

  applyMessage(
    entries: readonly TranscriptEntry[],
    activity: MessageActivity,
    context: EntryContext,
  ): TranscriptChange {
    const last = entries.at(-1);
    if (last && this.continuesMessage(last, activity)) {
      const merged = { ...last, text: last.text + activity.text };
      return { entries: [...entries.slice(0, -1), merged], changed: [merged] };
    }
    if (activity.role === 'user') {
      return this.appendEntry(entries, {
        kind: 'user',
        id: context.newId(),
        text: activity.text,
        at: context.now,
      });
    }
    return this.appendEntry(entries, {
      kind: activity.role,
      id: context.newId(),
      text: activity.text,
      at: context.now,
      ...(activity.messageId ? { messageId: activity.messageId } : {}),
    });
  }

  private continuesMessage(
    last: TranscriptEntry,
    activity: MessageActivity,
  ): last is TranscriptEntry & { text: string } {
    if (
      last.kind !== activity.role ||
      (last.kind !== 'agent' && last.kind !== 'thought' && last.kind !== 'user')
    ) {
      return false;
    }
    const lastMessageId = last.kind === 'user' ? undefined : last.messageId;
    return !activity.messageId || !lastMessageId || activity.messageId === lastMessageId;
  }

  applyTool(
    entries: readonly TranscriptEntry[],
    activity: ToolActivity,
    context: EntryContext,
  ): TranscriptChange {
    const index = entries.findIndex(
      (entry) => entry.kind === 'tool' && entry.id === activity.toolCallId,
    );
    const current = index >= 0 ? entries[index] : undefined;
    if (current?.kind !== 'tool') {
      return this.appendEntry(entries, {
        kind: 'tool',
        id: activity.toolCallId,
        title: activity.title ?? '',
        toolKind: activity.kind ?? 'other',
        status: activity.status ?? 'pending',
        diffs: activity.diffs ?? [],
        locations: activity.locations ?? [],
        at: context.now,
        ...(activity.output ? { output: this.capOutput(activity.output) } : {}),
      });
    }
    const updated: TranscriptEntry = {
      ...current,
      title: activity.title ?? current.title,
      toolKind: activity.kind ?? current.toolKind,
      status: activity.status ?? current.status,
      diffs: activity.diffs ?? current.diffs,
      locations: activity.locations ?? current.locations,
      ...(activity.output ? { output: this.capOutput(activity.output) } : {}),
    };
    return {
      entries: entries.map((entry, i) => (i === index ? updated : entry)),
      changed: [updated],
    };
  }

  private capOutput(output: string): string {
    return output.length <= MAX_TOOL_OUTPUT
      ? output
      : `…${output.slice(output.length - MAX_TOOL_OUTPUT + 1)}`;
  }

  upsertEntries(
    entries: readonly TranscriptEntry[],
    changed: readonly TranscriptEntry[],
  ): readonly TranscriptEntry[] {
    const merged = [...entries];
    for (const entry of changed) {
      const index = merged.findIndex((existing) => existing.id === entry.id);
      if (index >= 0) merged[index] = entry;
      else merged.push(entry);
    }
    return merged;
  }
}
