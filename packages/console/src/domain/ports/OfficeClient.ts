import type { CommandInput, CommandName } from '@cubo/contract/contract/Commands';
import type {
  FileChangeView,
  FileContentView,
  FileDiffView,
  FoundFilesView,
  ListingView,
  TaskArtifactsView,
  WorkspaceView,
} from '@cubo/contract/contract/Files';
import type { FolderListing } from '@cubo/contract/contract/Folders';
import type {
  ScriptText,
  StaffingCheckView,
  TaskStartView,
  TerminalHistoryView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import type { SlotsView, UsageQuery, UsageReportView } from '@cubo/contract/contract/Usage';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { OfficeFailure } from '../models/OfficeFailure';
import type { PairingOutcome } from '../models/PairingOutcome';

/** A file, or a folder, in one of a floor's workspaces. */
export type FileAddress = {
  readonly floorId: string;
  readonly workspaceId: string;
  readonly path: string;
};

export type EventHandlers = {
  onEvent(event: ServerEvent): void;
  onStatus(status: 'online' | 'offline'): void;
};

export type OfficeClient = {
  /** Pairs this page with the office (from its link, or from another tab), and tells how it stands; without it nothing can be asked. */
  pair(): Promise<PairingOutcome>;
  /** Whether the office still holds this page's console key; `undefined` when it could not say. */
  holdsKey(): Promise<boolean | undefined>;
  /** Tells when this page is given a console key: it paired, or another tab of this browser did. */
  onKeyGiven(listener: () => void): () => void;
  command<N extends CommandName>(
    name: N,
    input: CommandInput<N>,
  ): Promise<Result<unknown, OfficeFailure>>;
  /** The user lets an agent's proposal take effect, on events of the types they chose. */
  approveEventProposal(
    proposalId: string,
    types: readonly string[],
  ): Promise<Result<void, OfficeFailure>>;
  /** The user says no to an agent's proposal: the automation stays as it is. */
  declineEventProposal(proposalId: string): Promise<Result<void, OfficeFailure>>;
  startTask(input: CommandInput<'tasks.create'>): Promise<Result<TaskStartView, OfficeFailure>>;
  checkStaffing(
    input: CommandInput<'tasks.check'>,
  ): Promise<Result<StaffingCheckView, OfficeFailure>>;
  transcript(taskId: string): Promise<Result<readonly TranscriptEntry[], OfficeFailure>>;
  folders(path?: string): Promise<Result<FolderListing, OfficeFailure>>;
  /** Makes a sub-folder called `name` in the folder at `path`, and lists the new folder. */
  createFolder(path: string, name: string): Promise<Result<FolderListing, OfficeFailure>>;
  workspaces(floorId: string): Promise<Result<readonly WorkspaceView[], OfficeFailure>>;
  /** The files in a floor's folder whose path holds every word of a search. */
  findFiles(floorId: string, query: string): Promise<Result<FoundFilesView, OfficeFailure>>;
  listFiles(file: FileAddress): Promise<Result<ListingView, OfficeFailure>>;
  readFile(file: FileAddress): Promise<Result<FileContentView, OfficeFailure>>;
  fileChanges(
    workspace: Omit<FileAddress, 'path'>,
  ): Promise<Result<readonly FileChangeView[], OfficeFailure>>;
  fileDiff(file: FileAddress): Promise<Result<FileDiffView, OfficeFailure>>;
  taskFiles(taskId: string): Promise<Result<TaskArtifactsView, OfficeFailure>>;
  /** A file of a task's work as it was where the work began and as it is now. */
  taskDiff(taskId: string, path: string): Promise<Result<FileDiffView, OfficeFailure>>;
  /** What a terminal tab printed before its pane opened. */
  terminalHistory(tabId: string): Promise<Result<TerminalHistoryView, OfficeFailure>>;
  /** A kept script's file, or a proposal's text as it was proposed. */
  scriptText(scriptId: string): Promise<Result<ScriptText, OfficeFailure>>;
  /** Where a period's tokens went. */
  usage(query: UsageQuery): Promise<Result<UsageReportView, OfficeFailure>>;
  /** How many people may work at once, how busy they are, and what the office suggests. */
  slots(): Promise<Result<SlotsView, OfficeFailure>>;
  /**
   * Where the browser loads a file as it is: a picture, a video, a page. The address carries the token raw files have of
   * their own, which the office gives over the authenticated channel; it never carries the office's token.
   */
  rawUrl(file: FileAddress): Promise<Result<string, OfficeFailure>>;
  /** Streams office events; the first event after each (re)connection is a full snapshot. */
  events(handlers: EventHandlers): () => void;
};
