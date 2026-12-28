import type { Provider } from '@nestjs/common';
import { ExactRequests } from '../../domain/models/ExactRequests';
import { UncheckedRequests } from '../../domain/models/UncheckedRequests';
import { AgentRuntime } from '../../domain/ports/AgentRuntime';
import { ActingLog } from '../../domain/services/acting-log/ActingLog';
import { AgentTypeMoves } from '../../domain/services/agent-type-moves/AgentTypeMoves';
import { ChatTranscriptBook } from '../../domain/services/chat-transcript-book/ChatTranscriptBook';
import { CompactingRuntime } from '../../domain/services/compacting-runtime/CompactingRuntime';
import { Conversations } from '../../domain/services/conversations/Conversations';
import { NoticeBoard } from '../../domain/services/notice-board/NoticeBoard';
import { OfficeBootstrap } from '../../domain/services/office-bootstrap/OfficeBootstrap';
import { OfficeOracle } from '../../domain/services/office-oracle/OfficeOracle';
import { OfficeQueries } from '../../domain/services/office-queries/OfficeQueries';
import { PermissionDesk } from '../../domain/services/permission-desk/PermissionDesk';
import { ReviewDesk } from '../../domain/services/review-desk/ReviewDesk';
import { RuleReviewer } from '../../domain/services/rule-reviewer/RuleReviewer';
import { ChatContexts } from '../../domain/services/session-contexts/ChatContexts';
import { WorkshopContexts } from '../../domain/services/session-contexts/WorkshopContexts';
import { SettingsService } from '../../domain/services/settings-service/SettingsService';
import { SlotWatch } from '../../domain/services/slot-watch/SlotWatch';
import { TaskCardBoard } from '../../domain/services/task-card-board/TaskCardBoard';
import { TaskContextResolver } from '../../domain/services/task-context-resolver/TaskContextResolver';
import { TaskFresh } from '../../domain/services/task-fresh/TaskFresh';
import { TaskJournal } from '../../domain/services/task-journal/TaskJournal';
import { TaskNotices } from '../../domain/services/task-notices/TaskNotices';
import { TaskPrompts } from '../../domain/services/task-prompts/TaskPrompts';
import { TaskRewind } from '../../domain/services/task-rewind/TaskRewind';
import { TaskRunner } from '../../domain/services/task-runner/TaskRunner';
import { TaskStaffing } from '../../domain/services/task-staffing/TaskStaffing';
import { TaskTerminals } from '../../domain/services/task-terminals/TaskTerminals';
import { TaskTurns } from '../../domain/services/task-turns/TaskTurns';
import { TasksService } from '../../domain/services/tasks-service/TasksService';
import { TurnReader } from '../../domain/services/turn-reader/TurnReader';
import { TurnWatch } from '../../domain/services/turn-watch/TurnWatch';
import { UsageLedger } from '../../domain/services/usage-ledger/UsageLedger';
import { UsageQueries } from '../../domain/services/usage-queries/UsageQueries';
import { WorkshopTranscriptBook } from '../../domain/services/workshop-transcript-book/WorkshopTranscriptBook';

/**
 * The office's tasks: how they run, are staffed, reviewed and read, their conversations, permissions, notices, settings and
 * tokens, and what the windows read of the office.
 */
export const tasksProviders: Provider[] = [
  ActingLog,
  AgentTypeMoves,
  ChatTranscriptBook,
  CompactingRuntime,
  // Every session, a task's, a chat's or a workshop's, compacts its context when it grows over the user's limits.
  { provide: AgentRuntime, useExisting: CompactingRuntime },
  Conversations,
  NoticeBoard,
  OfficeBootstrap,
  OfficeOracle,
  RuleReviewer,
  UncheckedRequests,
  OfficeQueries,
  PermissionDesk,
  // With the desk that uses it: it needs the office’s key, so it is no model built from models alone.
  ExactRequests,
  ReviewDesk,
  ChatContexts,
  WorkshopContexts,
  SettingsService,
  SlotWatch,
  TaskContextResolver,
  TaskCardBoard,
  TaskJournal,
  TaskNotices,
  TaskPrompts,
  TaskFresh,
  TaskRewind,
  TaskRunner,
  TaskStaffing,
  TaskTerminals,
  TaskTurns,
  TasksService,
  TurnReader,
  TurnWatch,
  UsageLedger,
  UsageQueries,
  WorkshopTranscriptBook,
];
