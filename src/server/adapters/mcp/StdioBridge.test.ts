import { PassThrough } from 'node:stream';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import Fastify from 'fastify';
import { z } from 'zod';

import { defineTool } from '../../application/tools/OfficeTool';
import { registerMcpEndpoint } from './McpEndpoint';
import { runStdioBridge } from './StdioBridge';

const whoAmI = defineTool({
  name: 'who_am_i',
  description: 'Says which task calls.',
  input: z.object({}),
  run: async ({ taskId }) => Ok(`You are ${taskId}.`),
});

async function bridged(lines: readonly string[], fetcher: typeof fetch, url = 'http://office/mcp') {
  const input = new PassThrough();
  const output = new PassThrough();
  const written: string[] = [];
  output.on('data', (chunk: Buffer) => written.push(...chunk.toString().split('\n').filter(Boolean)));
  const running = runStdioBridge({ input, output, url, token: 'key-1', fetch: fetcher });
  for (const line of lines) input.write(`${line}\n`);
  input.end();
  await running;
  return written.map((line) => JSON.parse(line));
}

const call = (id: number) =>
  JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'who_am_i', arguments: {} } });

describe('runStdioBridge', () => {
  it('carries an agent’s calls to the office’s server with the task’s key, and writes back the answers', async () => {
    // Arrange
    const server = Fastify();
    registerMcpEndpoint(server, {
      taskFor: (token) => (token === 'key-1' ? 'task-1' : undefined),
      tools: async () => [whoAmI],
    });
    const address = await server.listen({ port: 0, host: '127.0.0.1' });

    // Act
    const answers = await bridged(
      [call(1), '', JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })],
      fetch,
      `${address}/mcp`,
    );
    await server.close();

    // Assert
    expect(answers).toEqual([
      { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'You are task-1.' }], isError: false } },
    ]);
  });

  it('writes back a JSON answer as it is', async () => {
    // Arrange
    const fetcher: typeof fetch = async () => new Response('{"jsonrpc":"2.0","id":3,"result":{}}');

    // Act
    const answers = await bridged([call(3)], fetcher);

    // Assert
    expect(answers).toEqual([{ jsonrpc: '2.0', id: 3, result: {} }]);
  });

  it('answers a call the office refuses with an error, and stays quiet about refused notifications', async () => {
    // Arrange
    const fetcher: typeof fetch = async () => new Response('nope', { status: 401 });

    // Act
    const answers = await bridged(
      [call(4), JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), 'not json', '[1]'],
      fetcher,
    );

    // Assert
    expect(answers).toEqual([
      { jsonrpc: '2.0', id: 4, error: { code: -32603, message: 'The office refused the call (401).' } },
    ]);
  });

  it('answers a call with an error when the office cannot be reached', async () => {
    // Arrange
    const fetcher: typeof fetch = async () => {
      throw new Error('connection refused');
    };

    // Act
    const answers = await bridged([JSON.stringify({ jsonrpc: '2.0', id: 'a', method: 'tools/list' })], fetcher);

    // Assert
    expect(answers).toEqual([
      {
        jsonrpc: '2.0',
        id: 'a',
        error: { code: -32603, message: 'The office is not reachable: Error: connection refused' },
      },
    ]);
  });

  it('ignores a request whose id is neither a string nor a number', async () => {
    // Arrange
    const fetcher: typeof fetch = async () => new Response('', { status: 500 });

    // Act
    const answers = await bridged([JSON.stringify({ jsonrpc: '2.0', id: null, method: 'x' })], fetcher);

    // Assert
    expect(answers).toEqual([]);
  });
});
