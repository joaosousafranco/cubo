import { type OfficeToolName, officeToolsOf } from '#shared/kernel/OfficeTools';

import type { AgentType } from '../../domain/models/agent-type/AgentType';
import type { Repository } from '../../domain/ports/Repository';
import type { TaskJournal } from '../../domain/services/tasks/TaskJournal';
import type { OfficeTool } from './OfficeTool';

/** The office tool each of the office's own MCP tools belongs to; colleague tools belong to none, so all get them. */
function familyOf(toolName: string): OfficeToolName | undefined {
  if (toolName.startsWith('terminal_')) return 'terminal';
  if (toolName.startsWith('web_')) return 'web';
  if (toolName.startsWith('browser_')) return 'browser';
  return undefined;
}

/** Which of the office's own tools a task's agent gets: those its agent type uses, and the ones everyone gets. */
export class TaskToolbox {
  constructor(
    private readonly journal: Pick<TaskJournal, 'get'>,
    private readonly agentTypes: Repository<AgentType>,
    private readonly tools: readonly OfficeTool[],
  ) {}

  async toolsFor(taskId: string): Promise<readonly OfficeTool[]> {
    const task = this.journal.get(taskId);
    const [type] = task ? await this.agentTypes.get(task.agentTypeId) : [undefined];
    const uses = type ? officeToolsOf(type) : [];
    return this.tools.filter((tool) => {
      const family = familyOf(tool.name);
      return !family || uses.includes(family);
    });
  }
}
