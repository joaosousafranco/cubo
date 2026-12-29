import { mock } from '@jsfsi-core/ts-crossplatform';
import type { Abstract, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { OfficeAddresses } from '../../domain/models/OfficeAddresses';
import { AgentRuntime } from '../../domain/ports/AgentRuntime';
import { AttachmentStore } from '../../domain/ports/AttachmentStore';
import { Branches } from '../../domain/ports/Branches';
import { ChatTranscriptStore } from '../../domain/ports/ChatTranscriptStore';
import { CheckCommands } from '../../domain/ports/CheckCommands';
import { Checkpoints } from '../../domain/ports/Checkpoints';
import { ConsoleBuild } from '../../domain/ports/ConsoleBuild';
import { HarnessRuntime } from '../../domain/ports/HarnessRuntime';
import { Machine } from '../../domain/ports/Machine';
import { NoticeStore } from '../../domain/ports/NoticeStore';
import { OfficeEvents } from '../../domain/ports/OfficeEvents';
import { OfficeSecrets } from '../../domain/ports/OfficeSecrets';
import { ProposalKey } from '../../domain/ports/ProposalKey';
import { ScratchSpace } from '../../domain/ports/ScratchSpace';
import { SecurityLog } from '../../domain/ports/SecurityLog';
import { SettingsStore } from '../../domain/ports/SettingsStore';
import { Clock, FolderInspector, IdGenerator, TextDigest } from '../../domain/ports/System';
import { TaskCopies } from '../../domain/ports/TaskCopies';
import { TaskTranscriptStore } from '../../domain/ports/TaskTranscriptStore';
import { ToolAccess } from '../../domain/ports/ToolAccess';
import { UsageStore } from '../../domain/ports/UsageStore';
import { WorkshopTranscriptStore } from '../../domain/ports/WorkshopTranscriptStore';
import { Worktrees } from '../../domain/ports/Worktrees';
import { AgentTypesService } from '../../domain/services/agent-types-service/AgentTypesService';
import { AppsService } from '../../domain/services/apps-service/AppsService';
import { CompactingRuntime } from '../../domain/services/compacting-runtime/CompactingRuntime';
import { ConnectorsService } from '../../domain/services/connectors-service/ConnectorsService';
import { DesignStudio } from '../../domain/services/design-studio/DesignStudio';
import { EventSourcesService } from '../../domain/services/event-sources-service/EventSourcesService';
import { EventTriggerProposals } from '../../domain/services/event-trigger-proposals/EventTriggerProposals';
import { FilesService } from '../../domain/services/files-service/FilesService';
import { FloorBrowsers } from '../../domain/services/floor-browsers/FloorBrowsers';
import { FloorChats } from '../../domain/services/floor-chats/FloorChats';
import { FloorLead } from '../../domain/services/floor-lead/FloorLead';
import { FloorTerminals } from '../../domain/services/floor-terminals/FloorTerminals';
import { FloorsService } from '../../domain/services/floors-service/FloorsService';
import { HarnessFolderSync } from '../../domain/services/harness-folder-sync/HarnessFolderSync';
import { HarnessesService } from '../../domain/services/harnesses-service/HarnessesService';
import { HireNamer } from '../../domain/services/hire-namer/HireNamer';
import { KeptScriptsService } from '../../domain/services/kept-scripts-service/KeptScriptsService';
import { NotebookService } from '../../domain/services/notebook-service/NotebookService';
import { PeopleLeaving } from '../../domain/services/people-leaving/PeopleLeaving';
import { PlaybookLibrary } from '../../domain/services/playbook-library/PlaybookLibrary';
import { PlaybookRunner } from '../../domain/services/playbook-runner/PlaybookRunner';
import { RulesService } from '../../domain/services/rules-service/RulesService';
import { SidePaneTestBrowsers } from '../../domain/services/side-pane-test-browsers/SidePaneTestBrowsers';
import { SkillLibrary } from '../../domain/services/skill-library/SkillLibrary';
import { SkillSources } from '../../domain/services/skill-sources/SkillSources';
import { SpecChangeService } from '../../domain/services/spec-change-service/SpecChangeService';
import { SpecService } from '../../domain/services/spec-service/SpecService';
import { StaffReservations } from '../../domain/services/staff-reservations/StaffReservations';
import { StaffService } from '../../domain/services/staff-service/StaffService';
import { TeamworkService } from '../../domain/services/teamwork-service/TeamworkService';
import { TemporaryStaff } from '../../domain/services/temporary-staff/TemporaryStaff';
import { ToolProposalsService } from '../../domain/services/tool-proposals-service/ToolProposalsService';
import { ToolsService } from '../../domain/services/tools-service/ToolsService';
import { VisitorsService } from '../../domain/services/visitors-service/VisitorsService';
import { Workshops } from '../../domain/services/workshops/Workshops';
import { ActingRecordsRepository } from '../../repositories/acting-records-repository/ActingRecordsRepository';
import { AgentTypeSeedsRepository } from '../../repositories/agent-type-seeds-repository/AgentTypeSeedsRepository';
import { AgentTypesRepository } from '../../repositories/agent-types-repository/AgentTypesRepository';
import { ConnectorsRepository } from '../../repositories/connectors-repository/ConnectorsRepository';
import { FloorsRepository } from '../../repositories/floors-repository/FloorsRepository';
import { HarnessesRepository } from '../../repositories/harnesses-repository/HarnessesRepository';
import { PlaybooksRepository } from '../../repositories/playbooks-repository/PlaybooksRepository';
import { RulesRepository } from '../../repositories/rules-repository/RulesRepository';
import { StaffRepository } from '../../repositories/staff-repository/StaffRepository';
import { TasksRepository } from '../../repositories/tasks-repository/TasksRepository';
import { modelsProviders } from './models.providers';
import { tasksProviders } from './tasks.providers';

/** What the tasks area reaches in other areas of the office, each left empty: only the wiring is under test. */
const OUTSIDE: (Type | Abstract<unknown>)[] = [
  EventSourcesService,
  EventTriggerProposals,
  HarnessRuntime,
  ActingRecordsRepository,
  AgentTypeSeedsRepository,
  AgentTypesRepository,
  AgentTypesService,
  AppsService,
  AttachmentStore,
  Branches,
  ChatTranscriptStore,
  CheckCommands,
  Checkpoints,
  Clock,
  ConnectorsRepository,
  ConsoleBuild,
  ConnectorsService,
  DesignStudio,
  FilesService,
  FloorBrowsers,
  FloorChats,
  FloorLead,
  FloorTerminals,
  FloorsRepository,
  FolderInspector,
  FloorsService,
  HarnessFolderSync,
  HarnessesRepository,
  HarnessesService,
  HireNamer,
  IdGenerator,
  Machine,
  KeptScriptsService,
  ToolsService,
  ToolProposalsService,
  NotebookService,
  NoticeStore,
  OfficeAddresses,
  OfficeEvents,
  OfficeSecrets,
  PeopleLeaving,
  PlaybookLibrary,
  PlaybookRunner,
  PlaybooksRepository,
  RulesRepository,
  RulesService,
  ProposalKey,
  ScratchSpace,
  SecurityLog,
  SettingsStore,
  SidePaneTestBrowsers,
  SkillLibrary,
  SkillSources,
  SpecChangeService,
  SpecService,
  StaffRepository,
  StaffReservations,
  StaffService,
  TaskCopies,
  TaskTranscriptStore,
  TasksRepository,
  TeamworkService,
  TemporaryStaff,
  TextDigest,
  ToolAccess,
  UsageStore,
  VisitorsService,
  WorkshopTranscriptStore,
  Workshops,
  Worktrees,
];

/** The classes the tasks area provides, without its port bindings. */
const CLASSES = tasksProviders.filter(
  (provider): provider is Type => typeof provider === 'function',
);

async function tasksModule() {
  return Test.createTestingModule({
    providers: [
      ...tasksProviders,
      ...modelsProviders,
      ...OUTSIDE.map((type) => ({ provide: type, useValue: mock({}) })),
    ],
  }).compile();
}

describe('tasksProviders', () => {
  describe('happy path', () => {
    it('builds every service of the area from the classes it injects, its cycles resolved by forward references', async () => {
      // Arrange
      const module = await tasksModule();

      // Act
      const built = CLASSES.map((type) => module.get(type) instanceof type);

      // Assert
      expect({ count: built.length, all: built.every(Boolean) }).toEqual({ count: 35, all: true });
      await module.close();
    });

    it('opens every session through the runtime that compacts its context', async () => {
      // Arrange
      const module = await tasksModule();

      // Act
      const runtime = module.get(AgentRuntime);

      // Assert
      expect(runtime).toBe(module.get(CompactingRuntime));
      await module.close();
    });
  });
});
