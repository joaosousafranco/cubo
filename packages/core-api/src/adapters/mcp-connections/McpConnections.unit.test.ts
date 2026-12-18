import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { TestModels } from '../../../test/TestModels';
import type { Connector } from '../../domain/models/Connector';
import { ConnectorCallFailure } from '../../domain/models/ConnectorCallFailure';
import { McpConnections } from './McpConnections';

const models = new TestModels();

const TSX = require.resolve('tsx/esm');
const FIXTURE = join(__dirname, '../../../test/fixtures/fake-mcp-server.mts');

/** An agent that gives up on a server after 2 s, for the server that never starts. */
class ImpatientMcpConnections extends McpConnections {
  protected override readonly timeoutMs = 2000;
}

/** A request's body, read whole. */
async function bodyOf(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : undefined;
}

/** An MCP server over HTTP with one tool, `echo`, for the caller its bearer token names; another token is refused. */
function echoServer(): Server {
  return createServer(async (request, response) => {
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
    if (token !== 'good') {
      response.writeHead(401).end();
      return;
    }
    const handler = createMcpHandler(
      () => {
        const server = new McpServer({ name: 'echo', version: '1.0.0' });
        server.registerTool(
          'echo',
          { description: 'Says it back', inputSchema: z.object({ text: z.string() }) },
          async ({ text }) => ({ content: [{ type: 'text', text: `task-1: ${text}` }] }),
        );
        return server;
      },
      { logger: {} },
    );
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers))
      if (typeof value === 'string') headers.set(name, value);
    const answer = await handler.fetch(
      new Request(`http://127.0.0.1${request.url}`, { method: request.method, headers }),
      { parsedBody: await bodyOf(request) },
    );
    response.writeHead(answer.status, Object.fromEntries(answer.headers.entries()));
    response.end(await answer.text());
  });
}

const connector = (overrides: Partial<Connector>): Connector => ({
  id: 'c-1',
  name: 'Notes',
  kind: 'mcpStdio',
  address: `"${process.execPath}" --import "${TSX}" "${FIXTURE}"`,
  signIn: { kind: 'env', variable: 'NOTES_TOKEN' },
  writes: 'ask',
  operations: [],
  createdAt: '2026-12-12T10:00:00.000Z',
  ...overrides,
});

describe('McpConnections', () => {
  describe('a server the office starts', () => {
    it('lists its tools, writing unless they only read, and calls them with the sign-in in its variable', async () => {
      // Arrange
      const mcp = new McpConnections(models.httpApi, models.connectorRules);

      // Act
      const [operations] = await mcp.operations(connector({}), 'tok');
      const [listed] = await mcp.call(connector({}), { operation: 'list_notes', input: {} }, 'tok');
      const [unsigned] = await mcp.call(
        connector({}),
        { operation: 'list_notes', input: {} },
        undefined,
      );
      const [added] = await mcp.call(
        connector({ signIn: { kind: 'none' } }),
        { operation: 'add_note', input: { text: 'hi' } },
        'tok',
      );
      const [, failed] = await mcp.call(connector({}), { operation: 'fail', input: {} }, undefined);

      // Assert
      expect({ operations, listed, unsigned, added, failed }).toEqual({
        operations: [
          { name: 'list_notes', description: 'Lists the notes', write: false },
          { name: 'add_note', description: '', write: true },
          { name: 'fail', description: 'Always fails', write: true },
        ],
        listed: 'notes for tok',
        unsigned: 'notes for nobody',
        added: 'added hi\n[image]',
        failed: new ConnectorCallFailure('it broke'),
      });
    }, 30_000);

    it('says so when the server does not start', async () => {
      // Act
      const [, failure] = await new ImpatientMcpConnections(
        models.httpApi,
        models.connectorRules,
      ).operations(connector({ address: 'no-such-command-anywhere' }), undefined);

      // Assert
      expect(failure?.message.startsWith('Notes did not answer:')).toBe(true);
    });
  });

  describe('a server over HTTP', () => {
    let server: Server;
    let url: string;

    beforeAll(async () => {
      server = echoServer();
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address: AddressInfo | string | null = server.address();
      url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/mcp`;
    });

    afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

    it('lists and calls its tools signed in on each request, and says so when the sign-in is refused', async () => {
      // Arrange
      const http = connector({ kind: 'mcpHttp', address: url, signIn: { kind: 'bearer' } });
      const mcp = new McpConnections(models.httpApi, models.connectorRules);

      // Act
      const [operations] = await mcp.operations(http, 'good');
      const [answer] = await mcp.call(http, { operation: 'echo', input: { text: 'hi' } }, 'good');
      const [, refused] = await mcp.operations(http, 'bad');

      // Assert
      expect({
        operations,
        answer,
        refused: refused?.message.startsWith('Notes did not answer:'),
      }).toEqual({
        operations: [{ name: 'echo', description: 'Says it back', write: true }],
        answer: 'task-1: hi',
        refused: true,
      });
    });
  });
});
