import { mock } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication, Provider } from '@nestjs/common';
import type { z } from 'zod';

import { MCP_PATH, McpController } from '../src/communication/mcp/mcp.controller';
import type { OfficeTool } from '../src/communication/tools/office-tool/OfficeTool';
import {
  type OfficePrompt,
  SkillPrompts,
} from '../src/communication/tools/skill-prompts/SkillPrompts';
import { TaskToolbox } from '../src/communication/tools/task-toolbox/TaskToolbox';
import { type ToolDefinition, ToolFamily } from '../src/communication/tools/tool-family/ToolFamily';
import { ToolGrants } from '../src/communication/tools/tool-grants/ToolGrants';
import { communicationTestingApp, communicationTestingServer } from './CommunicationTesting';

/** What the office's MCP endpoint serves in a test: whose keys are good, and each task's tools and prompts. */
export type McpServerParts = {
  readonly taskFor: (token: string) => string | undefined;
  readonly tools: (taskId: string) => Promise<readonly OfficeTool[]>;
  readonly prompts?: (taskId: string) => Promise<readonly OfficePrompt[]>;
};

/** One tool, as an office tool family would define it. */
export function testTool<S extends z.ZodObject>(definition: ToolDefinition<S>): OfficeTool {
  class OneTool extends ToolFamily {
    tools(): OfficeTool[] {
      return [this.define(definition)];
    }
  }
  const [tool] = new OneTool().tools();
  if (!tool) throw new Error('no tool');
  return tool;
}

function mcpProviders({ taskFor, tools, prompts = async () => [] }: McpServerParts): Provider[] {
  return [
    { provide: ToolGrants, useValue: mock<ToolGrants>({ taskFor }) },
    { provide: TaskToolbox, useValue: mock<TaskToolbox>({ toolsFor: tools }) },
    { provide: SkillPrompts, useValue: mock<SkillPrompts>({ promptsFor: prompts }) },
  ];
}

/** The office's MCP endpoint alone, booted as the office boots, for supertest. */
export function mcpTestingApp(parts: McpServerParts): Promise<INestApplication> {
  return communicationTestingApp({ controllers: [McpController], providers: mcpProviders(parts) });
}

/** The office's MCP endpoint alone, listening on a free port: its address, and how to stop it. */
export async function startMcpServer(
  parts: McpServerParts,
): Promise<{ url: string; close(): Promise<void> }> {
  const app = await communicationTestingServer({
    controllers: [McpController],
    providers: mcpProviders(parts),
  });
  const url = `${await app.getUrl()}${MCP_PATH}`;
  return { url, close: () => app.close() };
}
