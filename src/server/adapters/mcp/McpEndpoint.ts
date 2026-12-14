import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import type { FastifyInstance, FastifyRequest } from 'fastify';

import type { OfficeTool } from '../../application/tools/OfficeTool';
import type { OfficePrompt } from '../../application/tools/SkillTools';
import { TOOL_SERVER_NAME } from '../../application/tools/ToolGrants';

export const MCP_PATH = '/mcp';

export type McpEndpointOptions = {
  /** The task a key belongs to, if the key is still good. */
  readonly taskFor: (token: string) => string | undefined;
  /** The office's tools a task's agent may use. */
  readonly tools: (taskId: string) => Promise<readonly OfficeTool[]>;
  /** The prompts a task's agent is offered (its skills the user may run by name); none when left out. */
  readonly prompts?: (taskId: string) => Promise<readonly OfficePrompt[]>;
};

/**
 * The office's own MCP server, for the agents it runs. Each request carries the key of the task whose agent calls, so a tool
 * always knows its caller; a request without a good key is refused. The server keeps no sessions, so each request gets a
 * server of its own for its caller.
 */
export function registerMcpEndpoint(app: FastifyInstance, options: McpEndpointOptions): void {
  app.route({
    method: ['GET', 'POST', 'DELETE'],
    url: MCP_PATH,
    handler: async (request, reply) => {
      const token = bearerToken(request.headers.authorization);
      const taskId = token ? options.taskFor(token) : undefined;
      if (!taskId) return reply.code(401).send({ name: 'UnauthorizedFailure' });
      const tools = await options.tools(taskId);
      const prompts = (await options.prompts?.(taskId)) ?? [];
      const handler = createMcpHandler(() => serverFor(taskId, tools, prompts), { logger: {} });
      const response = await handler.fetch(webRequest(request), { parsedBody: request.body });
      return reply.send(response);
    },
  });
}

type ToolContent =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image'; readonly data: string; readonly mimeType: string };

function serverFor(taskId: string, tools: readonly OfficeTool[], prompts: readonly OfficePrompt[]): McpServer {
  const server = new McpServer({ name: TOOL_SERVER_NAME, version: '1.0.0' });
  for (const tool of tools) {
    server.registerTool(tool.name, { description: tool.description, inputSchema: tool.input }, async (input) => {
      const reply = await tool.call({ taskId }, input);
      const content: ToolContent[] = [{ type: 'text', text: reply.text }];
      if (reply.image) content.push({ type: 'image', data: reply.image, mimeType: 'image/png' });
      return { content, isError: reply.isError };
    });
  }
  for (const prompt of prompts) {
    server.registerPrompt(prompt.name, { description: prompt.description }, () => ({
      description: prompt.description,
      messages: [{ role: 'user', content: { type: 'text', text: prompt.text } }],
    }));
  }
  return server;
}

function webRequest(request: FastifyRequest): Request {
  const headers = new Headers();
  const raw = request.raw.rawHeaders;
  for (let index = 0; index + 1 < raw.length; index += 2) headers.append(raw[index]!, raw[index + 1]!);
  return new Request(`http://127.0.0.1${request.url}`, { method: request.method, headers });
}

function bearerToken(authorization: string | undefined): string | undefined {
  return authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
}
