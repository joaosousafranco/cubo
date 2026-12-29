import type { Provider } from '@nestjs/common';

import { AccessTokenFile } from '../../adapters/access-token-file/AccessTokenFile';
import { ACPAgentRuntime } from '../../adapters/acp-agent-runtime/ACPAgentRuntime';
import { LaunchResolver } from '../../adapters/acp-agent-runtime/LaunchResolver';
import { ACPConnector } from '../../adapters/acp-connector/ACPConnector';
import { ACPErrors } from '../../adapters/acp-errors/ACPErrors';
import { ACPToolServers } from '../../adapters/acp-tool-servers/ACPToolServers';
import { ACPTranslation } from '../../adapters/acp-translation/ACPTranslation';
import { AppCheckCommands } from '../../adapters/app-check-commands/AppCheckCommands';
import { BrowserLauncher } from '../../adapters/browser-launcher/BrowserLauncher';
import { CdpFields } from '../../adapters/cdp-fields/CdpFields';
import { CdpSockets } from '../../adapters/cdp-sockets/CdpSockets';
import { ChromeBrowserEngines } from '../../adapters/chrome-browser-engines/ChromeBrowserEngines';
import { ChromeDeckRenderer } from '../../adapters/chrome-deck-renderer/ChromeDeckRenderer';
import { ChromeLocations } from '../../adapters/chrome-locations/ChromeLocations';
import { ChromeProcess } from '../../adapters/chrome-process/ChromeProcess';
import { ProfileHolders } from '../../adapters/chrome-process/ProfileHolders';
import { ChromeTestBrowsers } from '../../adapters/chrome-test-browsers/ChromeTestBrowsers';
import { PlaywrightRun } from '../../adapters/chrome-test-browsers/PlaywrightRun';
import { ConnectorClientsByKind } from '../../adapters/connector-clients-by-kind/ConnectorClientsByKind';
import { ConsoleBundle } from '../../adapters/console-bundle/ConsoleBundle';
import { ConsolePairingLog } from '../../adapters/console-pairing-log/ConsolePairingLog';
import { ContentCheckpoints } from '../../adapters/content-checkpoints/ContentCheckpoints';
import { DebianInstaller } from '../../adapters/debian-installer/DebianInstaller';
import { DeckScratch } from '../../adapters/deck-scratch/DeckScratch';
import { DetachedProcesses } from '../../adapters/detached-processes/DetachedProcesses';
import { DiskWorkshopFolders } from '../../adapters/disk-workshop-folders/DiskWorkshopFolders';
import { FileAttachmentStore } from '../../adapters/file-attachment-store/FileAttachmentStore';
import { FileSystemErrors } from '../../adapters/file-system-errors/FileSystemErrors';
import { FolderCheckpoints } from '../../adapters/folder-checkpoints/FolderCheckpoints';
import { FolderSnapshot } from '../../adapters/folder-snapshot/FolderSnapshot';
import { GitBranches } from '../../adapters/git-branches/GitBranches';
import { GitChangesReader } from '../../adapters/git-changes-reader/GitChangesReader';
import { GitCheckpoints } from '../../adapters/git-checkpoints/GitCheckpoints';
import { GitCommand } from '../../adapters/git-command/GitCommand';
import { GitWorktrees } from '../../adapters/git-worktrees/GitWorktrees';
import { HttpApis } from '../../adapters/http-apis/HttpApis';
import { LoggedEventAudit } from '../../adapters/logged-event-audit/LoggedEventAudit';
import { LoggerProposalLog } from '../../adapters/logger-proposal-log/LoggerProposalLog';
import { LoggerSecurityLog } from '../../adapters/logger-security-log/LoggerSecurityLog';
import { MacInstaller } from '../../adapters/mac-installer/MacInstaller';
import { McpConnections } from '../../adapters/mcp-connections/McpConnections';
import { McpShimLocator } from '../../adapters/mcp-shim-locator/McpShimLocator';
import { NoInstaller } from '../../adapters/no-installer/NoInstaller';
import { NodeAccountDetails } from '../../adapters/node-account-details/NodeAccountDetails';
import { NodeAppFolders } from '../../adapters/node-app-folders/NodeAppFolders';
import { NodeEventSecrets } from '../../adapters/node-event-secrets/NodeEventSecrets';
import { NodeFileStamps } from '../../adapters/node-file-stamps/NodeFileStamps';
import { NodeFolderBrowser } from '../../adapters/node-folder-browser/NodeFolderBrowser';
import { NodeFolderInspector } from '../../adapters/node-folder-inspector/NodeFolderInspector';
import { NodeFolderRemover } from '../../adapters/node-folder-remover/NodeFolderRemover';
import { NodeHostPlatform } from '../../adapters/node-host-platform/NodeHostPlatform';
import { NodeInstallHost } from '../../adapters/node-install-host/NodeInstallHost';
import { NodeKeptScriptFiles } from '../../adapters/node-kept-script-files/NodeKeptScriptFiles';
import { NodeMachine } from '../../adapters/node-machine/NodeMachine';
import { NodeProcesses } from '../../adapters/node-processes/NodeProcesses';
import { NodeProgramRunner } from '../../adapters/node-program-runner/NodeProgramRunner';
import { NodePseudoTerminals } from '../../adapters/node-pseudo-terminals/NodePseudoTerminals';
import { NodeRandomSecrets } from '../../adapters/node-random-secrets/NodeRandomSecrets';
import { NodeRuntime } from '../../adapters/node-runtime/NodeRuntime';
import { NodeScratchSpace } from '../../adapters/node-scratch-space/NodeScratchSpace';
import { NodeTaskCopies } from '../../adapters/node-task-copies/NodeTaskCopies';
import { NodeTextDigest } from '../../adapters/node-text-digest/NodeTextDigest';
import { NodeToolPathTrust } from '../../adapters/node-tool-path-trust/NodeToolPathTrust';
import { NodeWorkspaceFiles } from '../../adapters/node-workspace-files/NodeWorkspaceFiles';
import { OfficeIgnoreFile } from '../../adapters/office-ignore-file/OfficeIgnoreFile';
import { OfficeSecretList } from '../../adapters/office-secret-list/OfficeSecretList';
import { OsRelease } from '../../adapters/os-release/OsRelease';
import { LinuxToolFinder } from '../../adapters/path-tool-finder/LinuxToolFinder';
import { MacToolFinder } from '../../adapters/path-tool-finder/MacToolFinder';
import { WindowsToolFinder } from '../../adapters/path-tool-finder/WindowsToolFinder';
import { PptxSlideFile } from '../../adapters/pptx-slide-file/PptxSlideFile';
import { ProcessConsoleLinkChannel } from '../../adapters/process-console-link-channel/ProcessConsoleLinkChannel';
import { ProgramToolVersions } from '../../adapters/program-tool-versions/ProgramToolVersions';
import { ProposalKeyFile } from '../../adapters/proposal-key-file/ProposalKeyFile';
import { QuietRemover } from '../../adapters/quiet-remover/QuietRemover';
import { RandomIds } from '../../adapters/random-ids/RandomIds';
import { RawFileToken } from '../../adapters/raw-file-token/RawFileToken';
import { ShellCheckCommands } from '../../adapters/shell-check-commands/ShellCheckCommands';
import { StdioBridge } from '../../adapters/stdio-bridge/StdioBridge';
import { SystemClock } from '../../adapters/system-clock/SystemClock';
import { SystemFileOpener } from '../../adapters/system-file-opener/SystemFileOpener';
import { WebSkillSources } from '../../adapters/web-skill-sources/WebSkillSources';
import { WhisperModelLoader } from '../../adapters/whisper-model-loader/WhisperModelLoader';
import { WhisperSpeechModel } from '../../adapters/whisper-speech-model/WhisperSpeechModel';
import { WindowsInstaller } from '../../adapters/windows-installer/WindowsInstaller';
import { KeyGuard } from '../../communication/tools/web-tools/KeyGuard';
import { ConsoleOrigins } from '../../domain/models/ConsoleOrigins';
import { Files } from '../../domain/models/Files';
import { OfficeAddresses } from '../../domain/models/OfficeAddresses';
import { AccountDetails } from '../../domain/ports/AccountDetails';
import { AppCommands } from '../../domain/ports/AppCommands';
import { AppFolders } from '../../domain/ports/AppFolders';
import { AttachmentStore } from '../../domain/ports/AttachmentStore';
import { Branches } from '../../domain/ports/Branches';
import { BrowserEngines } from '../../domain/ports/BrowserEngines';
import { ChatTranscriptStore } from '../../domain/ports/ChatTranscriptStore';
import { CheckCommands } from '../../domain/ports/CheckCommands';
import { Checkpoints } from '../../domain/ports/Checkpoints';
import { ConnectorClients } from '../../domain/ports/ConnectorClients';
import { ConsoleBuild } from '../../domain/ports/ConsoleBuild';
import { ConsoleLinkChannel } from '../../domain/ports/ConsoleLinkChannel';
import { DeckRenderer, SlideFileWriter } from '../../domain/ports/DeckRenderer';
import { EventAudit } from '../../domain/ports/EventAudit';
import { EventSecrets } from '../../domain/ports/EventSecrets';
import { FileOpener } from '../../domain/ports/FileOpener';
import { FileStamps } from '../../domain/ports/FileStamps';
import { FloorDataFolders } from '../../domain/ports/FloorDataFolders';
import { FolderBrowser } from '../../domain/ports/FolderBrowser';
import { GitChanges } from '../../domain/ports/GitChanges';
import { HarnessRuntime } from '../../domain/ports/HarnessRuntime';
import { HostPlatform } from '../../domain/ports/HostPlatform';
import { Installer } from '../../domain/ports/Installer';
import { InstallHost } from '../../domain/ports/InstallHost';
import { KeptScriptFiles } from '../../domain/ports/KeptScriptFiles';
import { Machine } from '../../domain/ports/Machine';
import { MachineAddresses } from '../../domain/ports/MachineAddresses';
import { NameTurnStore } from '../../domain/ports/NameTurnStore';
import { NoticeStore } from '../../domain/ports/NoticeStore';
import { OfficeSecrets } from '../../domain/ports/OfficeSecrets';
import { OfficeToken } from '../../domain/ports/OfficeToken';
import { PageStartScript } from '../../domain/ports/PageStartScript';
import { PairingLog } from '../../domain/ports/PairingLog';
import { ProgramRunner } from '../../domain/ports/ProgramRunner';
import { ProposalKey } from '../../domain/ports/ProposalKey';
import { ProposalLog } from '../../domain/ports/ProposalLog';
import { PseudoTerminals } from '../../domain/ports/PseudoTerminals';
import { RandomSecrets } from '../../domain/ports/RandomSecrets';
import { RawToken } from '../../domain/ports/RawToken';
import { ScratchSpace } from '../../domain/ports/ScratchSpace';
import { SecurityLog } from '../../domain/ports/SecurityLog';
import { SettingsStore } from '../../domain/ports/SettingsStore';
import { SkillSourceReader } from '../../domain/ports/SkillSourceReader';
import { SpeechModel } from '../../domain/ports/Speech';
import {
  Clock,
  FolderInspector,
  FolderRemover,
  IdGenerator,
  TextDigest,
} from '../../domain/ports/System';
import { TaskCopies } from '../../domain/ports/TaskCopies';
import { TaskTranscriptStore } from '../../domain/ports/TaskTranscriptStore';
import { TestBrowsers } from '../../domain/ports/TestBrowsers';
import { ToolFinder } from '../../domain/ports/ToolFinder';
import { ToolPathTrust } from '../../domain/ports/ToolPathTrust';
import { ToolVersions } from '../../domain/ports/ToolVersions';
import { TranscriptStore } from '../../domain/ports/TranscriptStore';
import { UsageStore } from '../../domain/ports/UsageStore';
import { WorkshopFolders } from '../../domain/ports/WorkshopFolders';
import { WorkshopTranscriptStore } from '../../domain/ports/WorkshopTranscriptStore';
import { WorkspaceFiles } from '../../domain/ports/WorkspaceFiles';
import { Worktrees } from '../../domain/ports/Worktrees';
import { ConsolePairing } from '../../domain/services/console-pairing/ConsolePairing';
import { PackageInstalls } from '../../domain/services/package-installs/PackageInstalls';
import { PackageProbes } from '../../domain/services/package-probes/PackageProbes';
import { ActingRecordsRepository } from '../../repositories/acting-records-repository/ActingRecordsRepository';
import { JsonActingRecordsRepository } from '../../repositories/acting-records-repository/JsonActingRecordsRepository';
import { AgentTypeSeedsRepository } from '../../repositories/agent-type-seeds-repository/AgentTypeSeedsRepository';
import { JsonAgentTypeSeedsRepository } from '../../repositories/agent-type-seeds-repository/JsonAgentTypeSeedsRepository';
import { AgentTypesRepository } from '../../repositories/agent-types-repository/AgentTypesRepository';
import { JsonAgentTypesRepository } from '../../repositories/agent-types-repository/JsonAgentTypesRepository';
import { AppsRepository } from '../../repositories/apps-repository/AppsRepository';
import { JsonAppsRepository } from '../../repositories/apps-repository/JsonAppsRepository';
import { ConnectorSecretsRepository } from '../../repositories/connector-secrets-repository/ConnectorSecretsRepository';
import { JsonConnectorSecretsRepository } from '../../repositories/connector-secrets-repository/JsonConnectorSecretsRepository';
import { ConnectorsRepository } from '../../repositories/connectors-repository/ConnectorsRepository';
import { JsonConnectorsRepository } from '../../repositories/connectors-repository/JsonConnectorsRepository';
import { DesignsRepository } from '../../repositories/designs-repository/DesignsRepository';
import { JsonDesignsRepository } from '../../repositories/designs-repository/JsonDesignsRepository';
import { EventLogRepository } from '../../repositories/event-log-repository/EventLogRepository';
import { JsonEventLogRepository } from '../../repositories/event-log-repository/JsonEventLogRepository';
import { EventSourceSecretsRepository } from '../../repositories/event-source-secrets-repository/EventSourceSecretsRepository';
import { JsonEventSourceSecretsRepository } from '../../repositories/event-source-secrets-repository/JsonEventSourceSecretsRepository';
import { EventSourcesRepository } from '../../repositories/event-sources-repository/EventSourcesRepository';
import { JsonEventSourcesRepository } from '../../repositories/event-sources-repository/JsonEventSourcesRepository';
import { EventTriggerProposalsRepository } from '../../repositories/event-trigger-proposals-repository/EventTriggerProposalsRepository';
import { JsonEventTriggerProposalsRepository } from '../../repositories/event-trigger-proposals-repository/JsonEventTriggerProposalsRepository';
import { FloorChatsRepository } from '../../repositories/floor-chats-repository/FloorChatsRepository';
import { JsonFloorChatsRepository } from '../../repositories/floor-chats-repository/JsonFloorChatsRepository';
import { FloorDataFiles } from '../../repositories/floor-split-repository/FloorDataFiles';
import { FloorsRepository } from '../../repositories/floors-repository/FloorsRepository';
import { JsonFloorsRepository } from '../../repositories/floors-repository/JsonFloorsRepository';
import { GuardRailsRepository } from '../../repositories/guard-rails-repository/GuardRailsRepository';
import { JsonGuardRailsRepository } from '../../repositories/guard-rails-repository/JsonGuardRailsRepository';
import { HarnessesRepository } from '../../repositories/harnesses-repository/HarnessesRepository';
import { JsonHarnessesRepository } from '../../repositories/harnesses-repository/JsonHarnessesRepository';
import { InMemoryTranscripts } from '../../repositories/in-memory-transcripts/InMemoryTranscripts';
import { JsonChatTranscriptStore } from '../../repositories/json-chat-transcript-store/JsonChatTranscriptStore';
import { JsonNameTurnStore } from '../../repositories/json-name-turn-store/JsonNameTurnStore';
import { JsonNoticeStore } from '../../repositories/json-notice-store/JsonNoticeStore';
import { JsonSettingsStore } from '../../repositories/json-settings-store/JsonSettingsStore';
import { JsonTaskTranscriptStore } from '../../repositories/json-task-transcript-store/JsonTaskTranscriptStore';
import { JsonUsageStore } from '../../repositories/json-usage-store/JsonUsageStore';
import { JsonKeptScriptsRepository } from '../../repositories/kept-scripts-repository/JsonKeptScriptsRepository';
import { KeptScriptsRepository } from '../../repositories/kept-scripts-repository/KeptScriptsRepository';
import { JsonLeadEntriesRepository } from '../../repositories/lead-entries-repository/JsonLeadEntriesRepository';
import { LeadEntriesRepository } from '../../repositories/lead-entries-repository/LeadEntriesRepository';
import { JsonMaterializedSetsRepository } from '../../repositories/materialized-sets-repository/JsonMaterializedSetsRepository';
import { MaterializedSetsRepository } from '../../repositories/materialized-sets-repository/MaterializedSetsRepository';
import { JsonNotebookRepository } from '../../repositories/notebook-repository/JsonNotebookRepository';
import { NotebookRepository } from '../../repositories/notebook-repository/NotebookRepository';
import { JsonPlaybookSeedsRepository } from '../../repositories/playbook-seeds-repository/JsonPlaybookSeedsRepository';
import { PlaybookSeedsRepository } from '../../repositories/playbook-seeds-repository/PlaybookSeedsRepository';
import { JsonPlaybooksRepository } from '../../repositories/playbooks-repository/JsonPlaybooksRepository';
import { PlaybooksRepository } from '../../repositories/playbooks-repository/PlaybooksRepository';
import { JsonRulesRepository } from '../../repositories/rules-repository/JsonRulesRepository';
import { RulesRepository } from '../../repositories/rules-repository/RulesRepository';
import { JsonSkillSeedsRepository } from '../../repositories/skill-seeds-repository/JsonSkillSeedsRepository';
import { SkillSeedsRepository } from '../../repositories/skill-seeds-repository/SkillSeedsRepository';
import { JsonSkillSourcesRepository } from '../../repositories/skill-sources-repository/JsonSkillSourcesRepository';
import { SkillSourcesRepository } from '../../repositories/skill-sources-repository/SkillSourcesRepository';
import { JsonSkillsRepository } from '../../repositories/skills-repository/JsonSkillsRepository';
import { SkillsRepository } from '../../repositories/skills-repository/SkillsRepository';
import { JsonSpecChangeRepository } from '../../repositories/spec-change-repository/JsonSpecChangeRepository';
import { SpecChangeRepository } from '../../repositories/spec-change-repository/SpecChangeRepository';
import { JsonSpecRepository } from '../../repositories/spec-repository/JsonSpecRepository';
import { SpecRepository } from '../../repositories/spec-repository/SpecRepository';
import { JsonStaffRepository } from '../../repositories/staff-repository/JsonStaffRepository';
import { StaffRepository } from '../../repositories/staff-repository/StaffRepository';
import { JsonTasksRepository } from '../../repositories/tasks-repository/JsonTasksRepository';
import { TasksRepository } from '../../repositories/tasks-repository/TasksRepository';
import { JsonToolProposalsRepository } from '../../repositories/tool-proposals-repository/JsonToolProposalsRepository';
import { ToolProposalsRepository } from '../../repositories/tool-proposals-repository/ToolProposalsRepository';

/** The finder for the system the office runs on: macOS and Windows have their own, and any other system is read as Linux. */
export function toolFinderFor(platform: NodeJS.Platform, runner: ProgramRunner): ToolFinder {
  if (platform === 'darwin') return new MacToolFinder();
  if (platform === 'win32') return new WindowsToolFinder(runner);
  return new LinuxToolFinder();
}

/** What each installer of the office is, to pick the one for this system. */
export type InstallerChoices = {
  readonly mac: Installer;
  readonly windows: Installer;
  readonly debian: Installer;
  readonly none: Installer;
};

/**
 * The installer for the system the office runs on: Homebrew on macOS, winget on Windows, apt on a Debian or Ubuntu system
 * (or one based on them, by its os-release file), and none on any other: that one lists the package ids and builds no command.
 */
export async function installerFor(
  platform: NodeJS.Platform,
  host: InstallHost,
  osRelease: OsRelease,
  choices: InstallerChoices,
): Promise<Installer> {
  if (platform === 'darwin') return choices.mac;
  if (platform === 'win32') return choices.windows;
  if (platform !== 'linux') return choices.none;
  return osRelease.parse((await host.osRelease()) ?? '').archive ? choices.debian : choices.none;
}

/** Every adapter and repository of the office, and the port each one stands behind. */
export const adaptersProviders: Provider[] = [
  NodeRuntime,
  AccessTokenFile,
  RawFileToken,
  DetachedProcesses,
  BrowserLauncher,
  McpShimLocator,
  ACPErrors,
  ACPTranslation,
  ACPConnector,
  LaunchResolver,
  ACPToolServers,
  StdioBridge,
  ACPAgentRuntime,
  { provide: HarnessRuntime, useExisting: ACPAgentRuntime },
  CdpFields,
  CdpSockets,
  QuietRemover,
  NodeProcesses,
  ProfileHolders,
  ChromeProcess,
  ChromeLocations,
  DeckScratch,
  PlaywrightRun,
  FileSystemErrors,
  OfficeIgnoreFile,
  GitCommand,
  FolderSnapshot,
  GitCheckpoints,
  ContentCheckpoints,
  HttpApis,
  McpConnections,
  WhisperModelLoader,
  { provide: AppCommands, useClass: AppCheckCommands },
  { provide: AppFolders, useClass: NodeAppFolders },
  { provide: AttachmentStore, useClass: FileAttachmentStore },
  { provide: Branches, useClass: GitBranches },
  { provide: BrowserEngines, useClass: ChromeBrowserEngines },
  // The guard keeps nothing between holds, so the tools' own instance and this one are the same to a page.
  { provide: PageStartScript, useClass: KeyGuard },
  { provide: ChatTranscriptStore, useClass: JsonChatTranscriptStore },
  { provide: CheckCommands, useClass: ShellCheckCommands },
  { provide: Checkpoints, useClass: FolderCheckpoints },
  { provide: Clock, useClass: SystemClock },
  { provide: TextDigest, useClass: NodeTextDigest },
  { provide: EventSecrets, useClass: NodeEventSecrets },
  { provide: EventAudit, useClass: LoggedEventAudit },
  { provide: OfficeSecrets, useClass: OfficeSecretList },
  { provide: ConnectorClients, useClass: ConnectorClientsByKind },
  { provide: ConsoleBuild, useClass: ConsoleBundle },
  { provide: ConsoleLinkChannel, useClass: ProcessConsoleLinkChannel },
  { provide: DeckRenderer, useClass: ChromeDeckRenderer },
  { provide: FileOpener, useClass: SystemFileOpener },
  { provide: FileStamps, useClass: NodeFileStamps },
  { provide: FolderBrowser, useClass: NodeFolderBrowser },
  { provide: FolderInspector, useClass: NodeFolderInspector },
  { provide: FolderRemover, useClass: NodeFolderRemover },
  { provide: GitChanges, useClass: GitChangesReader },
  { provide: IdGenerator, useClass: RandomIds },
  { provide: HostPlatform, useClass: NodeHostPlatform },
  { provide: Machine, useClass: NodeMachine },
  { provide: ProgramRunner, useClass: NodeProgramRunner },
  // Not an adapter: the questions the installers put to a package manager, through the program runner.
  PackageProbes,
  PackageInstalls,
  OsRelease,
  MacInstaller,
  WindowsInstaller,
  DebianInstaller,
  NoInstaller,
  { provide: InstallHost, useClass: NodeInstallHost },
  {
    provide: Installer,
    inject: [InstallHost, OsRelease, MacInstaller, WindowsInstaller, DebianInstaller, NoInstaller],
    useFactory: (
      host: InstallHost,
      osRelease: OsRelease,
      mac: MacInstaller,
      windows: WindowsInstaller,
      debian: DebianInstaller,
      none: NoInstaller,
    ) => installerFor(process.platform, host, osRelease, { mac, windows, debian, none }),
  },
  { provide: ToolProposalsRepository, useClass: JsonToolProposalsRepository },
  {
    provide: ToolFinder,
    inject: [ProgramRunner],
    useFactory: (runner: ProgramRunner) => toolFinderFor(process.platform, runner),
  },
  { provide: ToolPathTrust, useClass: NodeToolPathTrust },
  { provide: ToolVersions, useClass: ProgramToolVersions },
  { provide: AccountDetails, useClass: NodeAccountDetails },
  { provide: MachineAddresses, useClass: NodeMachine },
  // Not an adapter: the rules for a path, which depend on the system the office runs on.
  Files,
  // Not an adapter: the office's own addresses, which adapters and tools check against, built over the machine's.
  OfficeAddresses,
  // Likewise not adapters: how a browser becomes the office's console, and the origins its console is served from.
  ConsoleOrigins,
  ConsolePairing,
  { provide: OfficeToken, useExisting: AccessTokenFile },
  { provide: RawToken, useExisting: RawFileToken },
  { provide: PairingLog, useClass: ConsolePairingLog },
  { provide: SecurityLog, useClass: LoggerSecurityLog },
  { provide: ProposalLog, useClass: LoggerProposalLog },
  { provide: RandomSecrets, useClass: NodeRandomSecrets },
  { provide: ProposalKey, useClass: ProposalKeyFile },
  { provide: NameTurnStore, useClass: JsonNameTurnStore },
  { provide: NoticeStore, useClass: JsonNoticeStore },
  { provide: PseudoTerminals, useClass: NodePseudoTerminals },
  { provide: ScratchSpace, useClass: NodeScratchSpace },
  { provide: SettingsStore, useClass: JsonSettingsStore },
  { provide: SkillSourceReader, useClass: WebSkillSources },
  { provide: SlideFileWriter, useClass: PptxSlideFile },
  { provide: SpeechModel, useClass: WhisperSpeechModel },
  { provide: TaskCopies, useClass: NodeTaskCopies },
  { provide: TaskTranscriptStore, useClass: JsonTaskTranscriptStore },
  { provide: TestBrowsers, useClass: ChromeTestBrowsers },
  { provide: UsageStore, useClass: JsonUsageStore },
  { provide: WorkshopFolders, useClass: DiskWorkshopFolders },
  { provide: WorkshopTranscriptStore, useClass: InMemoryTranscripts },
  { provide: WorkspaceFiles, useClass: NodeWorkspaceFiles },
  { provide: KeptScriptFiles, useClass: NodeKeptScriptFiles },
  { provide: Worktrees, useClass: GitWorktrees },
  { provide: TranscriptStore, useExisting: TaskTranscriptStore },
  FloorDataFiles,
  { provide: FloorDataFolders, useExisting: FloorDataFiles },
  { provide: ActingRecordsRepository, useClass: JsonActingRecordsRepository },
  { provide: AgentTypeSeedsRepository, useClass: JsonAgentTypeSeedsRepository },
  { provide: AgentTypesRepository, useClass: JsonAgentTypesRepository },
  { provide: AppsRepository, useClass: JsonAppsRepository },
  { provide: ConnectorSecretsRepository, useClass: JsonConnectorSecretsRepository },
  { provide: ConnectorsRepository, useClass: JsonConnectorsRepository },
  { provide: DesignsRepository, useClass: JsonDesignsRepository },
  { provide: EventLogRepository, useClass: JsonEventLogRepository },
  { provide: EventSourceSecretsRepository, useClass: JsonEventSourceSecretsRepository },
  { provide: EventTriggerProposalsRepository, useClass: JsonEventTriggerProposalsRepository },
  { provide: EventSourcesRepository, useClass: JsonEventSourcesRepository },
  { provide: FloorChatsRepository, useClass: JsonFloorChatsRepository },
  { provide: FloorsRepository, useClass: JsonFloorsRepository },
  { provide: GuardRailsRepository, useClass: JsonGuardRailsRepository },
  { provide: HarnessesRepository, useClass: JsonHarnessesRepository },
  { provide: LeadEntriesRepository, useClass: JsonLeadEntriesRepository },
  { provide: MaterializedSetsRepository, useClass: JsonMaterializedSetsRepository },
  { provide: NotebookRepository, useClass: JsonNotebookRepository },
  { provide: SpecRepository, useClass: JsonSpecRepository },
  { provide: SpecChangeRepository, useClass: JsonSpecChangeRepository },
  { provide: KeptScriptsRepository, useClass: JsonKeptScriptsRepository },
  { provide: PlaybookSeedsRepository, useClass: JsonPlaybookSeedsRepository },
  { provide: PlaybooksRepository, useClass: JsonPlaybooksRepository },
  { provide: RulesRepository, useClass: JsonRulesRepository },
  { provide: SkillSeedsRepository, useClass: JsonSkillSeedsRepository },
  { provide: SkillSourcesRepository, useClass: JsonSkillSourcesRepository },
  { provide: SkillsRepository, useClass: JsonSkillsRepository },
  { provide: StaffRepository, useClass: JsonStaffRepository },
  { provide: TasksRepository, useClass: JsonTasksRepository },
];
