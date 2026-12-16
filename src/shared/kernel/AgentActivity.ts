import type { CompactionRecord, SessionCommand } from './Compaction';

export type ToolKind =
  | 'read'
  | 'edit'
  | 'delete'
  | 'move'
  | 'search'
  | 'execute'
  | 'think'
  | 'fetch'
  | 'switch_mode'
  | 'other';

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed';

export type FileDiff = {
  readonly path: string;
  readonly oldText?: string;
  readonly newText: string;
};

export type PlanItem = {
  readonly content: string;
  readonly status: 'pending' | 'in_progress' | 'completed';
  readonly priority: 'high' | 'medium' | 'low';
};

export type SelectOption = {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
};

export type SessionControls = {
  readonly modes: readonly SelectOption[];
  readonly currentModeId?: string;
  readonly models: readonly SelectOption[];
  readonly currentModelId?: string;
  /** How hard the agent thinks, when its harness lets you choose: the levels of the current model, lowest first. */
  readonly efforts?: readonly SelectOption[];
  readonly currentEffortId?: string;
};

export type Usage = {
  readonly used: number;
  readonly size: number;
  readonly cost?: { readonly amount: number; readonly currency: string };
};

export type NoticeSeverity = 'info' | 'warning' | 'error';

export type MessageActivity = {
  readonly type: 'message';
  readonly role: 'agent' | 'thought' | 'user';
  readonly messageId?: string;
  readonly text: string;
};

export type ToolActivity = {
  readonly type: 'tool';
  readonly toolCallId: string;
  readonly title?: string;
  readonly kind?: ToolKind;
  readonly status?: ToolStatus;
  readonly output?: string;
  readonly diffs?: readonly FileDiff[];
  readonly locations?: readonly string[];
};

/** What a person at work is doing now, as their last tool call shows: the floor draws them in that pose. */
export type TaskDoing = 'typing' | 'reading' | 'running' | 'browsing' | 'thinking';

/** What a tool call shows its agent doing; an update that names neither its kind nor its title changes nothing. */
export function doingOf(activity: Pick<ToolActivity, 'kind' | 'title'>): TaskDoing | undefined {
  if (activity.title && /browser/i.test(activity.title)) return 'browsing';
  switch (activity.kind) {
    case 'edit':
    case 'delete':
    case 'move':
      return 'typing';
    case 'read':
    case 'search':
      return 'reading';
    case 'execute':
      return 'running';
    case 'fetch':
      return 'browsing';
    case undefined:
      return activity.title ? 'thinking' : undefined;
    default:
      return 'thinking';
  }
}

export type AgentActivity =
  | MessageActivity
  | ToolActivity
  | { readonly type: 'plan'; readonly items: readonly PlanItem[] }
  | { readonly type: 'usage'; readonly usage: Usage }
  | { readonly type: 'controls'; readonly controls: Partial<SessionControls> }
  | { readonly type: 'title'; readonly title: string }
  | { readonly type: 'notice'; readonly severity: NoticeSeverity; readonly text: string }
  /** The slash commands the session's harness offers now. */
  | { readonly type: 'commands'; readonly commands: readonly SessionCommand[] }
  /** The office started or ended compacting the session's context. */
  | { readonly type: 'compacting'; readonly active: boolean }
  /** A compaction the office ran on the session. */
  | { readonly type: 'compaction'; readonly record: CompactionRecord };
