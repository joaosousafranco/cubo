// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type OfficeToolName, OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppTools } from '../app-tools/AppTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ColleagueTools } from '../colleague-tools/ColleagueTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorTools } from '../connector-tools/ConnectorTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignTools } from '../design-tools/DesignTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LeadTools } from '../lead-tools/LeadTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LibraryTools } from '../library-tools/LibraryTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NotebookTools } from '../notebook-tools/NotebookTools';
import type { OfficeTool } from '../office-tool/OfficeTool';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ReviewTools } from '../review-tools/ReviewTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RuleTools } from '../rule-tools/RuleTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ScheduleTools } from '../schedule-tools/ScheduleTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ScriptTools } from '../script-tools/ScriptTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillTools } from '../skill-tools/SkillTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecTools } from '../spec-tools/SpecTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TerminalTools } from '../terminal-tools/TerminalTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TestRunTools } from '../test-run-tools/TestRunTools';
import type { ToolFamily } from '../tool-family/ToolFamily';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolProposalTools } from '../tool-proposal-tools/ToolProposalTools';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WebTools } from '../web-tools/WebTools';

/**
 * Which of the office's own tools a task's agent gets: those its agent type uses, and the ones everyone gets; a type that may
 * not run commands gets no script tools.
 */
@Injectable()
export class TaskToolbox {
  private readonly families: readonly ToolFamily[];

  constructor(
    private readonly journal: TaskJournal,
    private readonly agentTypes: AgentTypesRepository,
    colleagues: ColleagueTools,
    leads: LeadTools,
    rules: RuleTools,
    notebook: NotebookTools,
    schedule: ScheduleTools,
    skills: SkillTools,
    terminal: TerminalTools,
    web: WebTools,
    testRuns: TestRunTools,
    connectors: ConnectorTools,
    apps: AppTools,
    designs: DesignTools,
    review: ReviewTools,
    scripts: ScriptTools,
    toolProposals: ToolProposalTools,
    library: LibraryTools,
    spec: SpecTools,
    private readonly officeTools: OfficeTools,
  ) {
    this.families = [
      colleagues,
      leads,
      rules,
      notebook,
      schedule,
      skills,
      terminal,
      web,
      testRuns,
      connectors,
      apps,
      designs,
      review,
      scripts,
      toolProposals,
      library,
      spec,
    ];
  }

  async toolsFor(taskId: string): Promise<readonly OfficeTool[]> {
    const task = this.journal.get(taskId);
    const [type] = task ? await this.agentTypes.get(task.agentTypeId) : [undefined];
    const uses = type ? this.officeTools.officeToolsOf(type) : [];
    return this.families
      .flatMap((family) => family.tools())
      .filter((tool) => {
        if (
          (tool.name.startsWith('scripts_') || tool.name === 'tools_propose') &&
          type?.mayRun === false
        ) {
          return false;
        }
        // A proposed skill is written in the task's folder, so a type that may not write cannot propose one.
        if (tool.name === 'skills_propose' && type?.mayWrite === false) return false;
        const family = this.officeToolOf(tool.name);
        return !family || uses.includes(family);
      });
  }

  /** The office tool each of the office's own MCP tools belongs to; colleague tools belong to none, so all get them. */
  private officeToolOf(toolName: string): OfficeToolName | undefined {
    if (toolName.startsWith('terminal_')) return 'terminal';
    if (toolName.startsWith('web_')) return 'web';
    if (toolName.startsWith('browser_')) return 'browser';
    return undefined;
  }
}
