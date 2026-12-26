import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { listeningOffice } from '../../../test/ListeningOffice';
import { TestModels } from '../../../test/TestModels';
import type { Connector } from '../../domain/models/Connector';
import { ConnectorCallFailure } from '../../domain/models/ConnectorCallFailure';
import { OFFICE_ADDRESS_REFUSAL, OfficeAddresses } from '../../domain/models/OfficeAddresses';
import type { MachineAddresses } from '../../domain/ports/MachineAddresses';
import { McpConnections } from './McpConnections';

const models = new TestModels();

/** The addresses of an office that listens nowhere: these tests reach their own server on a port of its choosing. */
const silentOffice = () => new OfficeAddresses(mock<MachineAddresses>({ addresses: () => [] }));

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
      const mcp = new McpConnections(models.httpApi, models.connectorRules, silentOffice());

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
    });

    it('says so when the server does not start', async () => {
      // Act
      const [, failure] = await new ImpatientMcpConnections(
        models.httpApi,
        models.connectorRules,
        silentOffice(),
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
      const mcp = new McpConnections(models.httpApi, models.connectorRules, silentOffice());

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

  describe('the office’s own address', () => {
    type Sent = { readonly url: string; readonly authorization: string | null };

    /** HTTP calls answered by script: an answer for each address, and a record of what was sent where. */
    class ScriptedMcpConnections extends McpConnections {
      readonly sent: Sent[] = [];

      constructor(
        private readonly answers: Record<string, () => Response>,
        office: OfficeAddresses = listeningOffice(),
      ) {
        super(models.httpApi, models.connectorRules, office);
      }

      protected override async fetching(url: string | URL, init?: RequestInit): Promise<Response> {
        this.sent.push({
          url: String(url),
          authorization: new Headers(init?.headers).get('authorization'),
        });
        const answer = this.answers[String(url)];
        if (!answer) throw new Error(`no answer for ${String(url)}`);
        return answer();
      }
    }

    const redirect = (to: string) => () =>
      new Response(null, { status: 307, headers: { location: to } });
    const http = (address: string) =>
      connector({ kind: 'mcpHttp', address, signIn: { kind: 'header', header: 'X-Api-Key' } });
    const urls = (mcp: ScriptedMcpConnections) => mcp.sent.map((one) => one.url);

    it('refuses a connector whose address is the office, and sends nothing', async () => {
      // Arrange
      const mcp = new ScriptedMcpConnections({});

      // Act
      const [, failure] = await mcp.operations(http('http://127.0.0.1:4517/mcp'), 'key');

      // Assert
      expect({
        failure: failure?.message.includes(OFFICE_ADDRESS_REFUSAL),
        sent: mcp.sent,
      }).toEqual({ failure: true, sent: [] });
    });

    it('never takes the sign-in to another origin, and never follows a redirect to the office', async () => {
      // Arrange
      const mcp = new ScriptedMcpConnections({
        'https://mcp.example.com/mcp': redirect('http://127.0.0.1:4517/api/snapshot'),
      });

      // Act
      const [, failure] = await mcp.operations(http('https://mcp.example.com/mcp'), 'key');

      // Assert
      expect({ failed: failure !== undefined, sent: mcp.sent }).toEqual({
        failed: true,
        sent: [{ url: 'https://mcp.example.com/mcp', authorization: null }],
      });
    });

    it('checks the hop of a redirect that stays within the origin, such as the upgrade to https', async () => {
      // Arrange: http://127.0.0.1 upgrades to https://127.0.0.1, which is the office when it listens on 443.
      const mcp = new ScriptedMcpConnections(
        { 'http://127.0.0.1/mcp': redirect('https://127.0.0.1/mcp') },
        listeningOffice(443),
      );

      // Act
      const [, failure] = await mcp.operations(http('http://127.0.0.1/mcp'), 'key');

      // Assert
      expect({
        failure: failure?.message.includes(OFFICE_ADDRESS_REFUSAL),
        sent: urls(mcp),
      }).toEqual({ failure: true, sent: ['http://127.0.0.1/mcp'] });
    });
  });
});
