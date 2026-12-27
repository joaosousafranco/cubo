import { mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';
import { anAgentType, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import type { AgentType } from '../../../domain/models/AgentType';
import type { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
import type { AppTools } from '../app-tools/AppTools';
import type { ColleagueTools } from '../colleague-tools/ColleagueTools';
import type { ConnectorTools } from '../connector-tools/ConnectorTools';
import type { DesignTools } from '../design-tools/DesignTools';
import type { LeadTools } from '../lead-tools/LeadTools';
import type { LibraryTools } from '../library-tools/LibraryTools';
import type { NotebookTools } from '../notebook-tools/NotebookTools';
import type { OfficeTool } from '../office-tool/OfficeTool';
import type { ReviewTools } from '../review-tools/ReviewTools';
import type { RuleTools } from '../rule-tools/RuleTools';
import type { ScheduleTools } from '../schedule-tools/ScheduleTools';
import type { ScriptTools } from '../script-tools/ScriptTools';
import type { SkillTools } from '../skill-tools/SkillTools';
import type { SpecTools } from '../spec-tools/SpecTools';
import type { TerminalTools } from '../terminal-tools/TerminalTools';
import type { TestRunTools } from '../test-run-tools/TestRunTools';
import { ToolFamily } from '../tool-family/ToolFamily';
import type { ToolProposalTools } from '../tool-proposal-tools/ToolProposalTools';
import type { WebTools } from '../web-tools/WebTools';
import { TaskToolbox } from './TaskToolbox';

const models = new TestModels();

/** A family whose tools are named as the test says. */
class NamedTools extends ToolFamily {
  constructor(private readonly names: readonly string[]) {
    super();
  }

  tools(): OfficeTool[] {
    return this.names.map((name) =>
      this.define({ name, description: name, input: z.object({}), run: async () => Ok(name) }),
    );
  }
}

function family<T extends ToolFamily>(...names: string[]): T {
  const named = new NamedTools(names);
  return mock<T>({ tools: () => named.tools() });
}

function toolbox(types: AgentType[]) {
  const tasks = [
    aTask({ id: 'task-1', agentTypeId: 'own' }),
    aTask({ id: 'task-2', agentTypeId: 'gone' }),
  ];
  return new TaskToolbox(
    mock<TaskJournal>({ get: (id: string) => tasks.find((task) => task.id === id) }),
    new InMemoryRepository(types),
    family<ColleagueTools>('delegate'),
    family<LeadTools>(),
    family<RuleTools>(),
    family<NotebookTools>(),
    family<ScheduleTools>(),
    family<SkillTools>(),
    family<TerminalTools>('terminal_run'),
    family<WebTools>('web_click'),
    family<TestRunTools>('browser_run_tests'),
    family<ConnectorTools>(),
    family<AppTools>(),
    family<DesignTools>(),
    family<ReviewTools>('delivery_report'),
    family<ScriptTools>('scripts_propose'),
    family<ToolProposalTools>('tools_propose'),
    family<LibraryTools>('skills_propose', 'agent_types_propose'),
    family<SpecTools>('spec_read'),
    models.officeTools,
  );
}

const names = async (box: TaskToolbox, taskId = 'task-1') =>
  (await box.toolsFor(taskId)).map((tool) => tool.name);

describe('TaskToolbox', () => {
  describe('happy path', () => {
    it('gives a type the floor tools it uses by default, and the tools everyone has, the spec among them', async () => {
      // Act
      const tools = await names(toolbox([anAgentType({ id: 'own', builtIn: false })]));

      // Assert
      expect(tools).toEqual([
        'delegate',
        'terminal_run',
        'web_click',
        'delivery_report',
        'scripts_propose',
        'tools_propose',
        'skills_propose',
        'agent_types_propose',
        'spec_read',
      ]);
    });

    it('leaves out the floor tools a type was not given', async () => {
      // Act
      const tools = [
        await names(toolbox([anAgentType({ id: 'own', tools: ['web'] })])),
        await names(toolbox([anAgentType({ id: 'own', tools: ['browser'] })])),
      ];

      // Assert
      expect(tools).toEqual([
        [
          'delegate',
          'web_click',
          'delivery_report',
          'scripts_propose',
          'tools_propose',
          'skills_propose',
          'agent_types_propose',
          'spec_read',
        ],
        [
          'delegate',
          'browser_run_tests',
          'delivery_report',
          'scripts_propose',
          'tools_propose',
          'skills_propose',
          'agent_types_propose',
          'spec_read',
        ],
      ]);
    });

    it('keeps the script tools and the tool proposals from a type that may not run commands', async () => {
      // Act
      const tools = await names(
        toolbox([anAgentType({ id: 'own', builtIn: false, mayRun: false })]),
      );

      // Assert
      expect(tools).toEqual([
        'delegate',
        'terminal_run',
        'web_click',
        'delivery_report',
        'skills_propose',
        'agent_types_propose',
        'spec_read',
      ]);
    });

    it('keeps the skills tool from a type that may not write, which has no folder to write one in', async () => {
      // Act
      const tools = await names(
        toolbox([anAgentType({ id: 'own', builtIn: false, mayWrite: false })]),
      );

      // Assert
      expect(tools).not.toContain('skills_propose');
      expect(tools).toContain('agent_types_propose');
    });
  });

  describe('error handling', () => {
    it('gives only the tools everyone has to a task it cannot place', async () => {
      // Arrange
      const box = toolbox([]);

      // Act
      const tools = [await names(box, 'task-2'), await names(box, 'unknown')];

      // Assert
      expect(tools).toEqual([
        [
          'delegate',
          'delivery_report',
          'scripts_propose',
          'tools_propose',
          'skills_propose',
          'agent_types_propose',
          'spec_read',
        ],
        [
          'delegate',
          'delivery_report',
          'scripts_propose',
          'tools_propose',
          'skills_propose',
          'agent_types_propose',
          'spec_read',
        ],
      ]);
    });
  });
});
