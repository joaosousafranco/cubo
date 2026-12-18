import { createServer, type IncomingMessage, type Server } from 'node:http';
import { TestModels } from '../../../test/TestModels';

import type { Connector } from '../../domain/models/Connector';
import { ConnectorCallFailure } from '../../domain/models/ConnectorCallFailure';
import { HttpApis } from './HttpApis';

const models = new TestModels();

/** An API client that gives up after 50 ms, for the API that never answers. */
class ImpatientHttpApis extends HttpApis {
  protected override readonly timeoutMs = 50;
}

type Seen = {
  readonly method: string;
  readonly url: string;
  readonly auth?: string;
  readonly key?: string;
  readonly body: string;
};

const SPEC = {
  paths: {
    '/issues': { get: { operationId: 'listIssues' }, post: { operationId: 'createIssue' } },
    '/slow': { get: { operationId: 'slow' } },
  },
};

let server: Server;
let base: string;
const seen: Seen[] = [];

function bodyOf(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => resolve(body));
  });
}

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const body = await bodyOf(request);
    seen.push({
      method: request.method ?? '',
      url: request.url ?? '',
      ...(request.headers.authorization ? { auth: request.headers.authorization } : {}),
      ...(typeof request.headers['x-api-key'] === 'string'
        ? { key: request.headers['x-api-key'] }
        : {}),
      body,
    });
    if (request.url === '/openapi.json') return response.end(JSON.stringify(SPEC));
    // Never answers: the caller's own time limit is the only way the call ends, however busy the machine is.
    if (request.url === '/slow') return;
    if (request.url === '/broken.json') return response.writeHead(500, 'Server Error').end('boom');
    if (request.url === '/graphql') return response.end('{"data":{"ok":true}}');
    return response.end(`${request.method} ${request.url}`);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterAll(
  () =>
    new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    }),
);
beforeEach(() => seen.splice(0));

const rest = (address: string): Connector => ({
  id: 'c-1',
  name: 'Tracker',
  kind: 'openapi',
  address,
  signIn: { kind: 'bearer' },
  writes: 'ask',
  operations: [],
  createdAt: '2026-12-12T10:00:00.000Z',
});

describe('HttpApis', () => {
  it('reads what a REST API can do from its description, signed in', async () => {
    // Act
    const [operations] = await new HttpApis(models.httpApi).operations(
      rest(`${base}/openapi.json`),
      'tok',
    );

    // Assert
    expect({ operations: operations?.map((each) => each.name), seen }).toEqual({
      operations: ['listIssues', 'createIssue', 'slow'],
      seen: [{ method: 'GET', url: '/openapi.json', auth: 'Bearer tok', body: '' }],
    });
  });

  it('calls a REST operation as its description says, with its body', async () => {
    // Act
    const [answer] = await new HttpApis(models.httpApi).call(
      rest(`${base}/openapi.json`),
      { operation: 'createIssue', input: { body: { title: 'Bug' } } },
      'tok',
    );

    // Assert
    expect({ answer, last: seen.at(-1) }).toEqual({
      answer: 'POST /issues',
      last: { method: 'POST', url: '/issues', auth: 'Bearer tok', body: '{"title":"Bug"}' },
    });
  });

  it('says what the API answered when it fails, what it is not and when it is out of reach or too slow', async () => {
    // Arrange: only the call to the API that never answers runs with a short time limit.
    const apis = new HttpApis(models.httpApi);
    const impatient = new ImpatientHttpApis(models.httpApi);

    // Act
    const failures = [
      (await apis.operations(rest(`${base}/broken.json`), undefined))[1],
      (await apis.call(rest(`${base}/broken.json`), { operation: 'x', input: {} }, undefined))[1],
      (
        await apis.call(rest(`${base}/openapi.json`), { operation: 'gone', input: {} }, undefined)
      )[1],
      (
        await impatient.call(
          rest(`${base}/openapi.json`),
          { operation: 'slow', input: {} },
          undefined,
        )
      )[1]?.message.startsWith(`Could not reach 127.0.0.1:`),
      (
        await apis.operations(rest('http://127.0.0.1:1/openapi.json'), undefined)
      )[1]?.message.startsWith('Could not reach 127.0.0.1:1:'),
    ];

    // Assert
    expect(failures).toEqual([
      new ConnectorCallFailure('500 Server Error: boom'),
      new ConnectorCallFailure('500 Server Error: boom'),
      new ConnectorCallFailure('The API describes no operation "gone" any more.'),
      true,
      true,
    ]);
  });

  it('runs GraphQL queries with a header of its own, and refuses a call without its text', async () => {
    // Arrange
    const graphql: Connector = {
      ...rest(`${base}/graphql`),
      kind: 'graphql',
      signIn: { kind: 'header', header: 'X-Api-Key' },
    };
    const apis = new HttpApis(models.httpApi);

    // Act
    const [operations] = await apis.operations(graphql, 'key');
    const [answer] = await apis.call(
      graphql,
      { operation: 'query', input: { query: '{ ok }' } },
      'key',
    );
    const [, invalid] = await apis.call(graphql, { operation: 'query', input: {} }, 'key');

    // Assert
    expect({ operations: operations?.length, answer, last: seen.at(-1), invalid }).toEqual({
      operations: 2,
      answer: '{"data":{"ok":true}}',
      last: { method: 'POST', url: '/graphql', key: 'key', body: '{"query":"{ ok }"}' },
      invalid: new ConnectorCallFailure('Give the GraphQL text as "query".'),
    });
  });
});
