import { mock } from '@jsfsi-core/ts-crossplatform';
import type { Abstract, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { McpController } from '../../communication/mcp/mcp.controller';
import { SkillPrompts } from '../../communication/tools/skill-prompts/SkillPrompts';
import { TaskToolbox } from '../../communication/tools/task-toolbox/TaskToolbox';
import { ToolGrants } from '../../communication/tools/tool-grants/ToolGrants';
import { OfficeAddresses } from '../../domain/models/OfficeAddresses';
import { ProposalKey } from '../../domain/ports/ProposalKey';
import { Clock, IdGenerator } from '../../domain/ports/System';
import { ToolAccess } from '../../domain/ports/ToolAccess';
import { AppsService } from '../../domain/services/apps-service/AppsService';
import { ConnectorsService } from '../../domain/services/connectors-service/ConnectorsService';
import { DesignStudio } from '../../domain/services/design-studio/DesignStudio';
import { EventTriggerProposals } from '../../domain/services/event-trigger-proposals/EventTriggerProposals';
import { FloorBrowsers } from '../../domain/services/floor-browsers/FloorBrowsers';
import { FloorDirector } from '../../domain/services/floor-director/FloorDirector';
import { FloorTerminals } from '../../domain/services/floor-terminals/FloorTerminals';
import { KeptScriptsService } from '../../domain/services/kept-scripts-service/KeptScriptsService';
import { LibraryProposalsService } from '../../domain/services/library-proposals-service/LibraryProposalsService';
import { NotebookService } from '../../domain/services/notebook-service/NotebookService';
import { PermissionDesk } from '../../domain/services/permission-desk/PermissionDesk';
import { ReviewDesk } from '../../domain/services/review-desk/ReviewDesk';
import { RulesService } from '../../domain/services/rules-service/RulesService';
import { SidePaneTestBrowsers } from '../../domain/services/side-pane-test-browsers/SidePaneTestBrowsers';
import { SkillLibrary } from '../../domain/services/skill-library/SkillLibrary';
import { SpecChangeService } from '../../domain/services/spec-change-service/SpecChangeService';
import { SpecService } from '../../domain/services/spec-service/SpecService';
import { TaskJournal } from '../../domain/services/task-journal/TaskJournal';
import { TaskRepeats } from '../../domain/services/task-repeats/TaskRepeats';
import { TeamworkService } from '../../domain/services/teamwork-service/TeamworkService';
import { ToolProposalsService } from '../../domain/services/tool-proposals-service/ToolProposalsService';
import { AgentTypesRepository } from '../../repositories/agent-types-repository/AgentTypesRepository';
import { FloorsRepository } from '../../repositories/floors-repository/FloorsRepository';
import { StaffRepository } from '../../repositories/staff-repository/StaffRepository';
import { modelsProviders } from './models.providers';
import { toolsControllers, toolsProviders } from './tools.providers';

/** What the tools reach in other areas of the office, each left empty: only the wiring is under test. */
const OUTSIDE: (Type | Abstract<unknown>)[] = [
  AgentTypesRepository,
  AppsService,
  Clock,
  ConnectorsService,
  DesignStudio,
  FloorBrowsers,
  FloorDirector,
  FloorTerminals,
  FloorsRepository,
  IdGenerator,
  KeptScriptsService,
  ToolProposalsService,
  LibraryProposalsService,
  OfficeAddresses,
  NotebookService,
  PermissionDesk,
  ReviewDesk,
  RulesService,
  ProposalKey,
  SidePaneTestBrowsers,
  SkillLibrary,
  SpecChangeService,
  SpecService,
  StaffRepository,
  TaskJournal,
  TaskRepeats,
  EventTriggerProposals,
  TeamworkService,
];

async function toolsModule() {
  return Test.createTestingModule({
    controllers: toolsControllers,
    providers: [
      ...toolsProviders,
      ...modelsProviders,
      ...OUTSIDE.map((type) => ({ provide: type, useValue: mock({ get: () => undefined }) })),
    ],
  }).compile();
}

describe('toolsProviders', () => {
  describe('happy path', () => {
    it('wires the MCP endpoint and every tool family from the classes they inject', async () => {
      // Arrange
      const module = await toolsModule();

      // Act
      const names = (await module.get(TaskToolbox).toolsFor('task-1')).map((tool) => tool.name);

      // Assert
      expect({
        controller: module.get(McpController) instanceof McpController,
        prompts: await module.get(SkillPrompts).promptsFor('task-1'),
        names,
      }).toEqual({
        controller: true,
        prompts: [],
        names: expect.arrayContaining([
          'colleagues_delegate',
          'floor_tasks',
          'skills_read',
          'delivery_report',
          'spec_read',
          'spec_intend',
          'spec_verify',
        ]),
      });
      await module.close();
    });

    it('hands tasks their keys through the one set of grants the endpoint checks', async () => {
      // Arrange
      const module = await toolsModule();

      // Act
      const access = module.get(ToolAccess);

      // Assert
      expect(access).toBe(module.get(ToolGrants));
      await module.close();
    });
  });
});
