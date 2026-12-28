import { mock } from '@jsfsi-core/ts-crossplatform';
import type { Abstract, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { OfficeAddresses } from '../../domain/models/OfficeAddresses';
import { AccountDetails } from '../../domain/ports/AccountDetails';
import { AgentRuntime } from '../../domain/ports/AgentRuntime';
import { CheckCommands } from '../../domain/ports/CheckCommands';
import { EventSecrets } from '../../domain/ports/EventSecrets';
import { FileStamps } from '../../domain/ports/FileStamps';
import { FloorDataFolders } from '../../domain/ports/FloorDataFolders';
import { HostPlatform } from '../../domain/ports/HostPlatform';
import { Installer } from '../../domain/ports/Installer';
import { KeptScriptFiles } from '../../domain/ports/KeptScriptFiles';
import { NameTurnStore } from '../../domain/ports/NameTurnStore';
import { OfficeEvents } from '../../domain/ports/OfficeEvents';
import { OfficeSecrets } from '../../domain/ports/OfficeSecrets';
import { ProposalKey } from '../../domain/ports/ProposalKey';
import { ProposalLog } from '../../domain/ports/ProposalLog';
import { Clock, FolderInspector, FolderRemover, IdGenerator } from '../../domain/ports/System';
import { ToolFinder } from '../../domain/ports/ToolFinder';
import { ToolVersions } from '../../domain/ports/ToolVersions';
import { WorkspaceFiles } from '../../domain/ports/WorkspaceFiles';
import { Worktrees } from '../../domain/ports/Worktrees';
import { AppsService } from '../../domain/services/apps-service/AppsService';
import { FloorChats } from '../../domain/services/floor-chats/FloorChats';
import { FloorLibraryService } from '../../domain/services/floor-library-service/FloorLibraryService';
import { HarnessFolderSync } from '../../domain/services/harness-folder-sync/HarnessFolderSync';
import { NoticeBoard } from '../../domain/services/notice-board/NoticeBoard';
import { OfficeOracle } from '../../domain/services/office-oracle/OfficeOracle';
import { ReviewDesk } from '../../domain/services/review-desk/ReviewDesk';
import { ChatContexts } from '../../domain/services/session-contexts/ChatContexts';
import { WorkshopContexts } from '../../domain/services/session-contexts/WorkshopContexts';
import { SettingsService } from '../../domain/services/settings-service/SettingsService';
import { SkillLibrary } from '../../domain/services/skill-library/SkillLibrary';
import { TaskCardBoard } from '../../domain/services/task-card-board/TaskCardBoard';
import { TaskJournal } from '../../domain/services/task-journal/TaskJournal';
import { TaskRunner } from '../../domain/services/task-runner/TaskRunner';
import { TaskTerminalAccess } from '../../domain/services/task-terminal-access/TaskTerminalAccess';
import { TasksService } from '../../domain/services/tasks-service/TasksService';
import { UsageLedger } from '../../domain/services/usage-ledger/UsageLedger';
import { AgentTypesRepository } from '../../repositories/agent-types-repository/AgentTypesRepository';
import { ConnectorsRepository } from '../../repositories/connectors-repository/ConnectorsRepository';
import { EventLogRepository } from '../../repositories/event-log-repository/EventLogRepository';
import { EventSourceSecretsRepository } from '../../repositories/event-source-secrets-repository/EventSourceSecretsRepository';
import { EventSourcesRepository } from '../../repositories/event-sources-repository/EventSourcesRepository';
import { EventTriggerProposalsRepository } from '../../repositories/event-trigger-proposals-repository/EventTriggerProposalsRepository';
import { FloorsRepository } from '../../repositories/floors-repository/FloorsRepository';
import { HarnessesRepository } from '../../repositories/harnesses-repository/HarnessesRepository';
import { KeptScriptsRepository } from '../../repositories/kept-scripts-repository/KeptScriptsRepository';
import { LeadEntriesRepository } from '../../repositories/lead-entries-repository/LeadEntriesRepository';
import { NotebookRepository } from '../../repositories/notebook-repository/NotebookRepository';
import { PlaybooksRepository } from '../../repositories/playbooks-repository/PlaybooksRepository';
import { RulesRepository } from '../../repositories/rules-repository/RulesRepository';
import { SpecChangeRepository } from '../../repositories/spec-change-repository/SpecChangeRepository';
import { SpecRepository } from '../../repositories/spec-repository/SpecRepository';
import { StaffRepository } from '../../repositories/staff-repository/StaffRepository';
import { ToolProposalsRepository } from '../../repositories/tool-proposals-repository/ToolProposalsRepository';
import { OfficeDataFolder } from '../office-data-folder/OfficeDataFolder';
import { modelsProviders } from './models.providers';
import { peopleProviders } from './people.providers';

/** What the people reach in other areas of the office, each left empty: only the wiring is under test. */
const OUTSIDE: (Type | Abstract<unknown>)[] = [
  ChatContexts,
  ConnectorsRepository,
  EventLogRepository,
  EventSecrets,
  EventSourceSecretsRepository,
  EventTriggerProposalsRepository,
  EventSourcesRepository,
  OfficeSecrets,
  WorkshopContexts,
  AccountDetails,
  AgentRuntime,
  AgentTypesRepository,
  AppsService,
  CheckCommands,
  Clock,
  FileStamps,
  FloorChats,
  FloorDataFolders,
  FloorLibraryService,
  FloorsRepository,
  FolderInspector,
  FolderRemover,
  HarnessesRepository,
  HarnessFolderSync,
  HostPlatform,
  IdGenerator,
  Installer,
  KeptScriptFiles,
  KeptScriptsRepository,
  LeadEntriesRepository,
  NameTurnStore,
  NotebookRepository,
  NoticeBoard,
  OfficeAddresses,
  OfficeDataFolder,
  OfficeEvents,
  OfficeOracle,
  PlaybooksRepository,
  ProposalKey,
  ProposalLog,
  ReviewDesk,
  RulesRepository,
  SettingsService,
  SkillLibrary,
  SpecChangeRepository,
  SpecRepository,
  TaskCardBoard,
  StaffRepository,
  TaskJournal,
  TaskRunner,
  TasksService,
  TaskTerminalAccess,
  ToolFinder,
  ToolProposalsRepository,
  ToolVersions,
  UsageLedger,
  WorkspaceFiles,
  Worktrees,
];

describe('peopleProviders', () => {
  describe('happy path', () => {
    it('builds every people service from the classes it injects, those it needs in a cycle included', async () => {
      // Arrange
      const module = await Test.createTestingModule({
        providers: [
          ...peopleProviders,
          ...modelsProviders,
          ...OUTSIDE.map((type) => ({ provide: type, useValue: mock() })),
        ],
      }).compile();

      // Act
      const classes = peopleProviders.filter(
        (provider): provider is Type => typeof provider === 'function',
      );
      const built = classes.filter((type) => module.get(type) instanceof type);

      // Assert
      expect({ classes: classes.length, built: built.length }).toEqual({
        classes: peopleProviders.length,
        built: 36,
      });
    });
  });
});
