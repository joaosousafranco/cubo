import type * as acp from '@agentclientprotocol/sdk';

/** The calls a session keeps at most: one that never says it ended is let go once this many came after it. */
export const REMEMBERED_CALLS = 64;

type Reported = {
  readonly title?: string;
  readonly rawInput?: unknown;
  readonly diffs: readonly acp.ToolCallContent[];
};

/**
 * What one session's tool calls were reported with. Some harnesses show a call's change or input as it starts and then
 * ask permission by its id alone, so the request is filled from those reports to be read in full.
 */
export class ACPToolCalls {
  private readonly calls = new Map<string, Reported>();

  note(update: acp.SessionUpdate): void {
    if (update.sessionUpdate !== 'tool_call' && update.sessionUpdate !== 'tool_call_update') return;
    const { toolCallId, status, title, rawInput, content } = update;
    if (status === 'completed' || status === 'failed') {
      this.calls.delete(toolCallId);
      return;
    }
    const known = this.calls.get(toolCallId);
    const diffs = this.diffsOf(content);
    this.calls.set(toolCallId, {
      title: title ?? known?.title,
      rawInput: rawInput ?? known?.rawInput,
      diffs: diffs.length > 0 ? diffs : (known?.diffs ?? []),
    });
    const [oldest] = this.calls.keys();
    if (this.calls.size > REMEMBERED_CALLS && oldest !== undefined) this.calls.delete(oldest);
  }

  /** The request's tool call, with what it leaves out taken from the call's reports. What it says itself stands. */
  completed(toolCall: acp.ToolCallUpdate): acp.ToolCallUpdate {
    const known = this.calls.get(toolCall.toolCallId);
    if (!known) return toolCall;
    const title = toolCall.title ?? known.title;
    const rawInput = toolCall.rawInput ?? known.rawInput;
    const lacksDiff = this.diffsOf(toolCall.content).length === 0 && known.diffs.length > 0;
    return {
      ...toolCall,
      ...(title === undefined ? {} : { title }),
      ...(rawInput === undefined ? {} : { rawInput }),
      ...(lacksDiff ? { content: [...known.diffs, ...(toolCall.content ?? [])] } : {}),
    };
  }

  private diffsOf(
    content: readonly acp.ToolCallContent[] | null | undefined,
  ): readonly acp.ToolCallContent[] {
    return (content ?? []).filter((item) => item.type === 'diff');
  }
}
