import type * as acp from '@agentclientprotocol/sdk';

import { MAX_REVIEW_INPUT } from '../../domain/models/RuleReviewPolicy';
import { NestedInput } from '../acp-nested-input/NestedInput';

/** The calls a session keeps at most: one that never says it ended is let go once this many came after it. */
export const REMEMBERED_CALLS = 64;

/** Stands for a report longer than the reviewer is sent: none of it is kept. */
const TOO_LONG = Symbol('too long');

type Reported = {
  readonly title?: string | typeof TOO_LONG;
  readonly rawInput?: unknown;
  readonly locations?: readonly acp.ToolCallLocation[] | typeof TOO_LONG;
  readonly diffs: readonly acp.ToolCallContent[] | typeof TOO_LONG;
};

/** A request's tool call as filled from its reports, and whether what it lacks was too long to keep. */
export type CompletedCall = { readonly toolCall: acp.ToolCallUpdate; readonly tooLong?: true };

/**
 * What one session's tool calls were reported with in the turn. Some harnesses show a call's change or input as it starts
 * and then ask permission by its id alone, so the request is filled from those reports to be read in full.
 */
export class ACPToolCalls {
  private readonly calls = new Map<string, Reported>();
  /** The calls that ended, or whose turn did: a late report of one brings nothing back. */
  private readonly ended = new Set<string>();

  note(update: acp.SessionUpdate): void {
    if (update.sessionUpdate !== 'tool_call' && update.sessionUpdate !== 'tool_call_update') return;
    const { toolCallId, status, title, rawInput, content, locations } = update;
    if (update.sessionUpdate === 'tool_call') {
      this.calls.delete(toolCallId);
      this.ended.delete(toolCallId);
    }
    if (status === 'completed' || status === 'failed') {
      this.calls.delete(toolCallId);
      this.ended.add(toolCallId);
      this.keepNewest(this.ended);
      return;
    }
    if (this.ended.has(toolCallId)) return;
    const known = this.calls.get(toolCallId);
    const diffs = this.diffsOf(content);
    this.calls.set(toolCallId, {
      title: title ? this.keptTitle(title) : known?.title,
      rawInput: rawInput === undefined || rawInput === null ? known?.rawInput : this.kept(rawInput),
      diffs: diffs.length > 0 ? this.kept(diffs) : (known?.diffs ?? []),
      locations: locations?.length ? this.kept(locations) : known?.locations,
    });
    this.keepNewest(this.calls);
  }

  /** Lets go of what was reported: the turn ended. Only the ids are kept, against late reports of them. */
  clear(): void {
    for (const toolCallId of this.calls.keys()) {
      this.ended.add(toolCallId);
      this.keepNewest(this.ended);
    }
    this.calls.clear();
  }

  /** The request's tool call, with what it leaves out taken from the call's reports. What it says itself stands. */
  completed(toolCall: acp.ToolCallUpdate): CompletedCall {
    const known = this.calls.get(toolCall.toolCallId);
    if (!known) return { toolCall };
    const lacksInput = toolCall.rawInput === undefined || toolCall.rawInput === null;
    const lacksDiff = this.diffsOf(toolCall.content).length === 0;
    const lacksLocations = !toolCall.locations?.length;
    const title = toolCall.title ?? known.title;
    const tooLong =
      title === TOO_LONG ||
      (lacksInput && known.rawInput === TOO_LONG) ||
      (lacksDiff && known.diffs === TOO_LONG) ||
      (lacksLocations && known.locations === TOO_LONG);
    const locations = lacksLocations && known.locations !== TOO_LONG ? known.locations : undefined;
    const rawInput = lacksInput ? known.rawInput : toolCall.rawInput;
    const diffs = lacksDiff && known.diffs !== TOO_LONG ? known.diffs : [];
    return {
      toolCall: {
        ...toolCall,
        ...(title === undefined || title === TOO_LONG ? {} : { title }),
        ...(rawInput === undefined || rawInput === TOO_LONG ? {} : { rawInput }),
        ...(diffs.length > 0 ? { content: [...diffs, ...(toolCall.content ?? [])] } : {}),
        ...(locations ? { locations: [...locations] } : {}),
      },
      ...(tooLong ? { tooLong } : {}),
    };
  }

  /** A report as it came, or only that it was too long. */
  private kept<T>(report: T): T | typeof TOO_LONG {
    // One nested too deeply is measured without being written out, and kept whole for the limits to read.
    const nested = new NestedInput(report);
    const length = nested.tooDeep() ? nested.length() : JSON.stringify(report).length;
    return length > MAX_REVIEW_INPUT ? TOO_LONG : report;
  }

  private keptTitle(title: string): string | typeof TOO_LONG {
    return title.length > MAX_REVIEW_INPUT ? TOO_LONG : title;
  }

  private keepNewest(kept: Map<string, Reported> | Set<string>): void {
    const [oldest] = kept.keys();
    if (kept.size > REMEMBERED_CALLS && oldest !== undefined) kept.delete(oldest);
  }

  private diffsOf(
    content: readonly acp.ToolCallContent[] | null | undefined,
  ): readonly acp.ToolCallContent[] {
    return (content ?? []).filter((item) => item.type === 'diff');
  }
}
