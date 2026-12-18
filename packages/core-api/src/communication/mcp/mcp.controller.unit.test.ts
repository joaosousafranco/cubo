import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { z } from 'zod';

import { mcpTestingApp, startMcpServer, testTool } from '../../../test/TestMcpServer';
import { ToolRefusal } from '../tools/office-tool/OfficeTool';
import { MCP_PATH } from './mcp.controller';

const echo = testTool({
  name: 'echo',
  description: 'Says it back, with the caller.',
  input: z.object({ text: z.string() }),
  run: async ({ taskId }, { text }) => {
    if (text === 'no') return Fail(new ToolRefusal('Not that.'));
    return text === 'look' ? Ok({ text: 'A picture.', image: 'cG5n' }) : Ok(`${taskId}: ${text}`);
  },
});

const PARTS = {
  taskFor: (token: string) => (token === 'good' ? 'task-1' : undefined),
  tools: async () => [echo],
};

function rpc(app: INestApplication, method: string, params: unknown, token = 'good') {
  return request(app.getHttpServer())
    .post(MCP_PATH)
    .set('authorization', `Bearer ${token}`)
    .set('accept', 'application/json, text/event-stream')
    .set('mcp-protocol-version', '2025-06-18')
    .send({ jsonrpc: '2.0', id: 1, method, params });
}

/** The JSON-RPC message in a reply, whether it came as JSON or as one SSE event. */
function message(body: string): unknown {
  const data = body.split('\n').find((line) => line.startsWith('data:'));
  return JSON.parse(data ? data.slice('data:'.length) : body);
}

describe('McpController', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  describe('POST /mcp', () => {
    describe('happy path', () => {
      it('introduces the office’s server', async () => {
        // Arrange
        app = await mcpTestingApp(PARTS);

        // Act
        const reply = await rpc(app, 'initialize', {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'agent', version: '1' },
        });

        // Assert
        expect({ status: reply.status, message: message(reply.text) }).toMatchObject({
          status: 200,
          message: { result: { serverInfo: { name: 'cubo' } } },
        });
      });

      it('lists the tools of the task whose key called', async () => {
        // Arrange
        const tools = vi.fn(async () => [echo]);
        app = await mcpTestingApp({ ...PARTS, tools });

        // Act
        const reply = await rpc(app, 'tools/list', {});

        // Assert
        expect({ message: message(reply.text), calls: tools.mock.calls }).toMatchObject({
          message: {
            result: { tools: [{ name: 'echo', description: 'Says it back, with the caller.' }] },
          },
          calls: [['task-1']],
        });
      });

      it('offers the task’s prompts, and gives one', async () => {
        // Arrange
        app = await mcpTestingApp({
          ...PARTS,
          prompts: async () => [
            { name: 'release', description: 'Cuts a release.', text: 'Tag it.' },
          ],
        });

        // Act
        const listed = await rpc(app, 'prompts/list', {});
        const got = await rpc(app, 'prompts/get', { name: 'release' });

        // Assert
        expect({ listed: message(listed.text), got: message(got.text) }).toMatchObject({
          listed: { result: { prompts: [{ name: 'release', description: 'Cuts a release.' }] } },
          got: {
            result: { messages: [{ role: 'user', content: { type: 'text', text: 'Tag it.' } }] },
          },
        });
      });

      it('runs a tool for the task whose key called it', async () => {
        // Arrange
        app = await mcpTestingApp(PARTS);

        // Act
        const [done, refused, pictured] = await Promise.all([
          rpc(app, 'tools/call', { name: 'echo', arguments: { text: 'hi' } }),
          rpc(app, 'tools/call', { name: 'echo', arguments: { text: 'no' } }),
          rpc(app, 'tools/call', { name: 'echo', arguments: { text: 'look' } }),
        ]);

        // Assert
        expect([message(done.text), message(refused.text), message(pictured.text)]).toMatchObject([
          { result: { content: [{ type: 'text', text: 'task-1: hi' }], isError: false } },
          { result: { content: [{ type: 'text', text: 'Not that.' }], isError: true } },
          {
            result: {
              content: [
                { type: 'text', text: 'A picture.' },
                { type: 'image', data: 'cG5n', mimeType: 'image/png' },
              ],
              isError: false,
            },
          },
        ]);
      });

      it('accepts a notification with an empty answer', async () => {
        // Arrange
        app = await mcpTestingApp(PARTS);

        // Act
        const reply = await request(app.getHttpServer())
          .post(MCP_PATH)
          .set('authorization', 'Bearer good')
          .set('accept', 'application/json, text/event-stream')
          .set('mcp-protocol-version', '2025-06-18')
          .send({ jsonrpc: '2.0', method: 'notifications/initialized' });

        // Assert
        expect([reply.status, reply.text]).toEqual([202, '']);
      });

      it('answers on a real port, as agents reach it', async () => {
        // Arrange
        const server = await startMcpServer(PARTS);

        // Act
        const reply = await fetch(server.url, {
          method: 'POST',
          headers: {
            authorization: 'Bearer good',
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'mcp-protocol-version': '2025-06-18',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
        });
        const text = await reply.text();
        await server.close();

        // Assert
        expect({ url: server.url, status: reply.status, message: message(text) }).toMatchObject({
          url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/),
          status: 200,
          message: { result: { tools: [{ name: 'echo' }] } },
        });
      });
    });

    describe('error handling', () => {
      it('refuses a request without a key, or with one that is no longer good', async () => {
        // Arrange
        app = await mcpTestingApp(PARTS);

        // Act
        const [missing, wrong] = await Promise.all([
          request(app.getHttpServer()).post(MCP_PATH).send({}),
          rpc(app, 'tools/list', {}, 'bad'),
        ]);

        // Assert
        expect([missing.status, missing.body, wrong.status, wrong.body]).toEqual([
          401,
          { name: 'UnauthorizedFailure' },
          401,
          { name: 'UnauthorizedFailure' },
        ]);
      });
    });
  });

  describe('GET and DELETE /mcp', () => {
    describe('error handling', () => {
      it('refuses them without a good key', async () => {
        // Arrange
        app = await mcpTestingApp(PARTS);

        // Act
        const [get, remove] = await Promise.all([
          request(app.getHttpServer()).get(MCP_PATH),
          request(app.getHttpServer()).delete(MCP_PATH).set('authorization', 'Bearer bad'),
        ]);

        // Assert
        expect([get.status, remove.status]).toEqual([401, 401]);
      });

      it('passes them to the MCP server, which keeps no sessions to stream or end', async () => {
        // Arrange
        app = await mcpTestingApp(PARTS);

        // Act
        const [get, remove] = await Promise.all([
          request(app.getHttpServer())
            .get(MCP_PATH)
            .set('authorization', 'Bearer good')
            .set('accept', 'text/event-stream'),
          request(app.getHttpServer()).delete(MCP_PATH).set('authorization', 'Bearer good'),
        ]);

        // Assert
        expect([get.status, remove.status]).toEqual([405, 405]);
      });
    });
  });
});
