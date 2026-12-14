import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import Fastify from 'fastify';
import { z } from 'zod';

import { defineTool, ToolRefusal } from '../../application/tools/OfficeTool';
import { MCP_PATH, registerMcpEndpoint } from './McpEndpoint';

const echo = defineTool({
  name: 'echo',
  description: 'Says it back, with the caller.',
  input: z.object({ text: z.string() }),
  run: async ({ taskId }, { text }) => {
    if (text === 'no') return Fail(new ToolRefusal('Not that.'));
    return text === 'look' ? Ok({ text: 'A picture.', image: 'cG5n' }) : Ok(`${taskId}: ${text}`);
  },
});

async function endpoint(withPrompts = false) {
  const app = Fastify();
  registerMcpEndpoint(app, {
    taskFor: (token) => (token === 'good' ? 'task-1' : undefined),
    tools: async () => [echo],
    ...(withPrompts
      ? { prompts: async () => [{ name: 'release', description: 'Cuts a release.', text: 'Tag it.' }] }
      : {}),
  });
  await app.ready();
  return app;
}

function rpc(method: string, params: unknown, token = 'good') {
  return {
    method: 'POST' as const,
    url: MCP_PATH,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
    },
    payload: { jsonrpc: '2.0', id: 1, method, params },
  };
}

/** The JSON-RPC message in a reply, whether it came as JSON or as one SSE event. */
function message(body: string): unknown {
  const data = body.split('\n').find((line) => line.startsWith('data:'));
  return JSON.parse(data ? data.slice('data:'.length) : body);
}

describe('McpEndpoint', () => {
  it('refuses a request without a good key', async () => {
    // Arrange
    const app = await endpoint();

    // Act
    const [missing, wrong] = await Promise.all([
      app.inject({ method: 'POST', url: MCP_PATH, payload: {} }),
      app.inject(rpc('tools/list', {}, 'bad')),
    ]);

    // Assert
    expect([missing.statusCode, wrong.statusCode]).toEqual([401, 401]);
    await app.close();
  });

  it('introduces the office’s server', async () => {
    // Arrange
    const app = await endpoint();

    // Act
    const reply = await app.inject(
      rpc('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'agent', version: '1' },
      }),
    );

    // Assert
    expect(message(reply.body)).toMatchObject({ result: { serverInfo: { name: 'cubo' } } });
    await app.close();
  });

  it('lists the office’s tools', async () => {
    // Arrange
    const app = await endpoint();

    // Act
    const reply = await app.inject(rpc('tools/list', {}));

    // Assert
    expect(message(reply.body)).toMatchObject({
      result: { tools: [{ name: 'echo', description: 'Says it back, with the caller.' }] },
    });
    await app.close();
  });

  it('offers the task’s prompts, and gives one', async () => {
    // Arrange
    const app = await endpoint(true);

    // Act
    const listed = await app.inject(rpc('prompts/list', {}));
    const got = await app.inject(rpc('prompts/get', { name: 'release' }));

    // Assert
    expect({ listed: message(listed.body), got: message(got.body) }).toMatchObject({
      listed: { result: { prompts: [{ name: 'release', description: 'Cuts a release.' }] } },
      got: { result: { messages: [{ role: 'user', content: { type: 'text', text: 'Tag it.' } }] } },
    });
    await app.close();
  });

  it('runs a tool for the task whose key called it', async () => {
    // Arrange
    const app = await endpoint();

    // Act
    const [done, refused, pictured] = await Promise.all([
      app.inject(rpc('tools/call', { name: 'echo', arguments: { text: 'hi' } })),
      app.inject(rpc('tools/call', { name: 'echo', arguments: { text: 'no' } })),
      app.inject(rpc('tools/call', { name: 'echo', arguments: { text: 'look' } })),
    ]);

    // Assert
    expect([message(done.body), message(refused.body), message(pictured.body)]).toMatchObject([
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
    await app.close();
  });
});
