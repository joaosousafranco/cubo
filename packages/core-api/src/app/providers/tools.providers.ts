import type { Provider, Type } from '@nestjs/common';

import { McpController } from '../../communication/mcp/mcp.controller';
import { AppTools } from '../../communication/tools/app-tools/AppTools';
import { ColleagueTools } from '../../communication/tools/colleague-tools/ColleagueTools';
import { ConnectorTools } from '../../communication/tools/connector-tools/ConnectorTools';
import { DesignTools } from '../../communication/tools/design-tools/DesignTools';
import { LeadTools } from '../../communication/tools/lead-tools/LeadTools';
import { LibraryTools } from '../../communication/tools/library-tools/LibraryTools';
import { NotebookTools } from '../../communication/tools/notebook-tools/NotebookTools';
import { ReviewTools } from '../../communication/tools/review-tools/ReviewTools';
import { RuleTools } from '../../communication/tools/rule-tools/RuleTools';
import { ScheduleTools } from '../../communication/tools/schedule-tools/ScheduleTools';
import { ScriptTools } from '../../communication/tools/script-tools/ScriptTools';
import { SkillPrompts } from '../../communication/tools/skill-prompts/SkillPrompts';
import { SkillTools } from '../../communication/tools/skill-tools/SkillTools';
import { SpecTools } from '../../communication/tools/spec-tools/SpecTools';
import { TaskSkills } from '../../communication/tools/task-skills/TaskSkills';
import { TaskToolbox } from '../../communication/tools/task-toolbox/TaskToolbox';
import { TerminalTools } from '../../communication/tools/terminal-tools/TerminalTools';
import { TestRunTools } from '../../communication/tools/test-run-tools/TestRunTools';
import { ToolGrants } from '../../communication/tools/tool-grants/ToolGrants';
import { ToolProposalTools } from '../../communication/tools/tool-proposal-tools/ToolProposalTools';
import { ActionJudge } from '../../communication/tools/web-tools/ActionJudge';
import { KeyGuard } from '../../communication/tools/web-tools/KeyGuard';
import { PageScripts } from '../../communication/tools/web-tools/PageScripts';
import { WebKeys } from '../../communication/tools/web-tools/WebKeys';
import { WebTools } from '../../communication/tools/web-tools/WebTools';
import { ToolAccess } from '../../domain/ports/ToolAccess';
import { TaskTerminalAccess } from '../../domain/services/task-terminal-access/TaskTerminalAccess';

/** The office's own tools for its agents: each tool family, the keys to them, and what a task's agent gets. */
export const toolsProviders: Provider[] = [
  ToolGrants,
  { provide: ToolAccess, useExisting: ToolGrants },
  TaskTerminalAccess,
  TaskSkills,
  SkillPrompts,
  ActionJudge,
  KeyGuard,
  PageScripts,
  WebKeys,
  ColleagueTools,
  LeadTools,
  RuleTools,
  NotebookTools,
  SpecTools,
  ScriptTools,
  ToolProposalTools,
  LibraryTools,
  ScheduleTools,
  SkillTools,
  TerminalTools,
  WebTools,
  TestRunTools,
  ConnectorTools,
  AppTools,
  DesignTools,
  ReviewTools,
  TaskToolbox,
];

/** The office's MCP endpoint, at `/mcp`. */
export const toolsControllers: Type[] = [McpController];
