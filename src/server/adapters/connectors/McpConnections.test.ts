import { createRequire } from 'node:module';
import { join } from 'node:path';

import { Ok } from '@jsfsi-core/ts-crossplatform';
import Fastify, { type FastifyInstance } from 'fastify';
import { z } from 'zod';

import { defineTool } from '../../application/tools/OfficeTool';
import type { Connector } from '../../domain/models/connector/Connector';
import { ConnectorCallFailure } from '../../domain/models/connector/failures/ConnectorCallFailure';
import { registerMcpEndpoint } from '../mcp/McpEndpoint';
import { McpConnections } from './McpConnections';

const TSX = createRequire(import.meta.url).resolve('tsx/esm');
const FIXTURE = join(import.meta.dirname, '../../test/fixtures/fake-mcp-server.ts');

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
      const mcp = new McpConnections();

      // Act
      const [operations] = await mcp.operations(connector({}), 'tok');
      const [listed] = await mcp.call(connector({}), { operation: 'list_notes', input: {} }, 'tok');
      const [unsigned] = await mcp.call(connector({}), { operation: 'list_notes', input: {} }, undefined);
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
      const [, failure] = await new McpConnections(2000).operations(
        connector({ address: 'no-such-command-anywhere' }),
        undefined,
      );

      // Assert
      expect(failure?.message.startsWith('Notes did not answer:')).toBe(true);
    });
  });

  describe('a server over HTTP', () => {
    let app: FastifyInstance;
    let url: string;

    beforeAll(async () => {
      app = Fastify();
      registerMcpEndpoint(app, {
        taskFor: (token) => (token === 'good' ? 'task-1' : undefined),
        tools: async () => [
          defineTool({
            name: 'echo',
            description: 'Says it back',
            input: z.object({ text: z.string() }),
            run: async ({ taskId }, { text }) => Ok(`${taskId}: ${text}`),
          }),
        ],
      });
      url = `${await app.listen({ port: 0, host: '127.0.0.1' })}/mcp`;
    });

    afterAll(() => app.close());

    it('lists and calls its tools signed in on each request, and says so when the sign-in is refused', async () => {
      // Arrange
      const http = connector({ kind: 'mcpHttp', address: url, signIn: { kind: 'bearer' } });
      const mcp = new McpConnections();

      // Act
      const [operations] = await mcp.operations(http, 'good');
      const [answer] = await mcp.call(http, { operation: 'echo', input: { text: 'hi' } }, 'good');
      const [, refused] = await mcp.operations(http, 'bad');

      // Assert
      expect({ operations, answer, refused: refused?.message.startsWith('Notes did not answer:') }).toEqual({
        operations: [{ name: 'echo', description: 'Says it back', write: true }],
        answer: 'task-1: hi',
        refused: true,
      });
    });
  });
});
