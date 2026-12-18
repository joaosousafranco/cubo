import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { Controller, Delete, Get, Post, Req, Res } from '@nestjs/common';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';

import type { OfficeTool } from '../tools/office-tool/OfficeTool';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type OfficePrompt, SkillPrompts } from '../tools/skill-prompts/SkillPrompts';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskToolbox } from '../tools/task-toolbox/TaskToolbox';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TOOL_SERVER_NAME, ToolGrants } from '../tools/tool-grants/ToolGrants';

export const MCP_PATH = '/mcp';

type ToolContent =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'image'; readonly data: string; readonly mimeType: string };

/**
 * The office's own MCP server, for the agents it runs. Each request carries the key of the task whose agent calls, so a tool
 * always knows its caller; a request without a good key is refused. The server keeps no sessions, so each request gets a
 * server of its own for its caller.
 */
@Controller(MCP_PATH)
export class McpController {
  constructor(
    private readonly grants: ToolGrants,
    private readonly toolbox: TaskToolbox,
    private readonly prompts: SkillPrompts,
  ) {}

  @Get()
  async stream(@Req() request: ExpressRequest, @Res() response: ExpressResponse): Promise<void> {
    await this.answer(request, response);
  }

  @Post()
  async message(@Req() request: ExpressRequest, @Res() response: ExpressResponse): Promise<void> {
    await this.answer(request, response);
  }

  @Delete()
  async end(@Req() request: ExpressRequest, @Res() response: ExpressResponse): Promise<void> {
    await this.answer(request, response);
  }

  private async answer(request: ExpressRequest, response: ExpressResponse): Promise<void> {
    const token = this.bearerToken(request.headers.authorization);
    const taskId = token ? this.grants.taskFor(token) : undefined;
    if (!taskId) {
      response.status(401).json({ name: 'UnauthorizedFailure' });
      return;
    }
    const tools = await this.toolbox.toolsFor(taskId);
    const prompts = await this.prompts.promptsFor(taskId);
    const handler = createMcpHandler(() => this.serverFor(taskId, tools, prompts), { logger: {} });
    const answer = await handler.fetch(this.webRequest(request), { parsedBody: request.body });
    await this.send(answer, response);
  }

  private serverFor(
    taskId: string,
    tools: readonly OfficeTool[],
    prompts: readonly OfficePrompt[],
  ): McpServer {
    const server = new McpServer({ name: TOOL_SERVER_NAME, version: '1.0.0' });
    for (const tool of tools) {
      server.registerTool(
        tool.name,
        { description: tool.description, inputSchema: tool.input },
        async (input) => {
          const reply = await tool.call({ taskId }, input);
          const content: ToolContent[] = [{ type: 'text', text: reply.text }];
          if (reply.image)
            content.push({ type: 'image', data: reply.image, mimeType: 'image/png' });
          return { content, isError: reply.isError };
        },
      );
    }
    for (const prompt of prompts) {
      server.registerPrompt(prompt.name, { description: prompt.description }, () => ({
        description: prompt.description,
        messages: [{ role: 'user', content: { type: 'text', text: prompt.text } }],
      }));
    }
    return server;
  }

  /** The Express request as the web `Request` the MCP handler reads; its body comes apart, already parsed. */
  private webRequest(request: ExpressRequest): Request {
    const headers = new Headers();
    const raw = request.rawHeaders;
    for (let index = 0; index + 1 < raw.length; index += 2)
      headers.append(raw[index]!, raw[index + 1]!);
    return new Request(`http://127.0.0.1${request.originalUrl}`, {
      method: request.method,
      headers,
    });
  }

  /** Writes the MCP handler's answer back through Express: its status, its headers and its body as it streams. */
  private async send(answer: Response, response: ExpressResponse): Promise<void> {
    response.status(answer.status);
    answer.headers.forEach((value, name) => {
      response.setHeader(name, value);
    });
    if (answer.body) {
      for await (const chunk of answer.body) response.write(chunk);
    }
    response.end();
  }

  private bearerToken(authorization: string | undefined): string | undefined {
    return authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  }
}
