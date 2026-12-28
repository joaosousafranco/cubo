import { mock } from '@jsfsi-core/ts-crossplatform';
import type { Abstract, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Files } from '../../domain/models/Files';
import { AgentRuntime } from '../../domain/ports/AgentRuntime';
import { AppCommands } from '../../domain/ports/AppCommands';
import { AppFolders } from '../../domain/ports/AppFolders';
import { BrowserEngines } from '../../domain/ports/BrowserEngines';
import { ConnectorClients } from '../../domain/ports/ConnectorClients';
import { DeckRenderer, SlideFileWriter } from '../../domain/ports/DeckRenderer';
import { FileOpener } from '../../domain/ports/FileOpener';
import { GitChanges } from '../../domain/ports/GitChanges';
import { OfficeEvents } from '../../domain/ports/OfficeEvents';
import { ProposalKey } from '../../domain/ports/ProposalKey';
import { PseudoTerminals } from '../../domain/ports/PseudoTerminals';
import { SkillSourceReader } from '../../domain/ports/SkillSourceReader';
import { SpeechModel } from '../../domain/ports/Speech';
import { Clock, FolderInspector, IdGenerator } from '../../domain/ports/System';
import { TaskCopies } from '../../domain/ports/TaskCopies';
import { TestBrowsers } from '../../domain/ports/TestBrowsers';
import { WorkshopFolders } from '../../domain/ports/WorkshopFolders';
import { WorkspaceFiles } from '../../domain/ports/WorkspaceFiles';
import { AgentTypesService } from '../../domain/services/agent-types-service/AgentTypesService';
import { ChatTranscriptBook } from '../../domain/services/chat-transcript-book/ChatTranscriptBook';
import { HarnessesService } from '../../domain/services/harnesses-service/HarnessesService';
import { OfficeOracle } from '../../domain/services/office-oracle/OfficeOracle';
import { PermissionDesk } from '../../domain/services/permission-desk/PermissionDesk';
import { PlaybookLibrary } from '../../domain/services/playbook-library/PlaybookLibrary';
import { RulesService } from '../../domain/services/rules-service/RulesService';
import { ChatContexts } from '../../domain/services/session-contexts/ChatContexts';
import { WorkshopContexts } from '../../domain/services/session-contexts/WorkshopContexts';
import { SettingsService } from '../../domain/services/settings-service/SettingsService';
import { TaskJournal } from '../../domain/services/task-journal/TaskJournal';
import { TaskPrompts } from '../../domain/services/task-prompts/TaskPrompts';
import { TaskRunner } from '../../domain/services/task-runner/TaskRunner';
import { TaskTerminalAccess } from '../../domain/services/task-terminal-access/TaskTerminalAccess';
import { TasksService } from '../../domain/services/tasks-service/TasksService';
import { UsageLedger } from '../../domain/services/usage-ledger/UsageLedger';
import { WorkshopTranscriptBook } from '../../domain/services/workshop-transcript-book/WorkshopTranscriptBook';
import { AgentTypesRepository } from '../../repositories/agent-types-repository/AgentTypesRepository';
import { AppsRepository } from '../../repositories/apps-repository/AppsRepository';
import { ConnectorSecretsRepository } from '../../repositories/connector-secrets-repository/ConnectorSecretsRepository';
import { ConnectorsRepository } from '../../repositories/connectors-repository/ConnectorsRepository';
import { DesignsRepository } from '../../repositories/designs-repository/DesignsRepository';
import { FloorChatsRepository } from '../../repositories/floor-chats-repository/FloorChatsRepository';
import { FloorsRepository } from '../../repositories/floors-repository/FloorsRepository';
import { HarnessesRepository } from '../../repositories/harnesses-repository/HarnessesRepository';
import { MaterializedSetsRepository } from '../../repositories/materialized-sets-repository/MaterializedSetsRepository';
import { SkillSourcesRepository } from '../../repositories/skill-sources-repository/SkillSourcesRepository';
import { SkillsRepository } from '../../repositories/skills-repository/SkillsRepository';
import { StaffRepository } from '../../repositories/staff-repository/StaffRepository';
import { OfficeDataFolder } from '../office-data-folder/OfficeDataFolder';
import { modelsProviders } from './models.providers';
import { workplaceProviders } from './workplace.providers';

/** What the workplace reaches in other areas of the office, each left empty: only the wiring is under test. */
const OUTSIDE: (Type | Abstract<unknown>)[] = [
  ChatContexts,
  WorkshopContexts,
  AgentRuntime,
  AgentTypesRepository,
  AgentTypesService,
  AppCommands,
  AppFolders,
  AppsRepository,
  BrowserEngines,
  ChatTranscriptBook,
  Clock,
  ConnectorClients,
  ConnectorSecretsRepository,
  ConnectorsRepository,
  DeckRenderer,
  DesignsRepository,
  FileOpener,
  Files,
  FloorChatsRepository,
  FolderInspector,
  FloorsRepository,
  GitChanges,
  HarnessesRepository,
  IdGenerator,
  MaterializedSetsRepository,
  OfficeEvents,
  OfficeOracle,
  PermissionDesk,
  PlaybookLibrary,
  HarnessesService,
  PseudoTerminals,
  RulesService,
  ProposalKey,
  SettingsService,
  SkillSourceReader,
  SkillSourcesRepository,
  SkillsRepository,
  SlideFileWriter,
  SpeechModel,
  StaffRepository,
  TaskCopies,
  TaskJournal,
  TaskPrompts,
  TaskRunner,
  TaskTerminalAccess,
  TasksService,
  TestBrowsers,
  UsageLedger,
  WorkshopFolders,
  WorkshopTranscriptBook,
  WorkspaceFiles,
];

describe('workplaceProviders', () => {
  describe('happy path', () => {
    it('builds every workplace service from the classes it injects', async () => {
      // Arrange
      const module = await Test.createTestingModule({
        providers: [
          ...workplaceProviders,
          ...modelsProviders,
          ...OUTSIDE.map((type) => ({ provide: type, useValue: mock() })),
          {
            provide: OfficeDataFolder,
            useValue: mock<OfficeDataFolder>({ path: () => '/data', globalPath: () => '/data' }),
          },
        ],
      }).compile();

      // Act
      const classes = workplaceProviders.filter(
        (provider): provider is Type => typeof provider === 'function',
      );
      const built = classes.filter((type) => module.get(type) instanceof type);

      // Assert
      expect({ classes: classes.length, built: built.length }).toEqual({
        classes: workplaceProviders.length,
        built: 20,
      });
    });
  });
});
