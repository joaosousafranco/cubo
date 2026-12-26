import { createServer, type IncomingMessage, type Server } from 'node:http';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { listeningOffice } from '../../../test/ListeningOffice';
import { TestModels } from '../../../test/TestModels';

import type { Connector } from '../../domain/models/Connector';
import { ConnectorCallFailure } from '../../domain/models/ConnectorCallFailure';
import { OFFICE_ADDRESS_REFUSAL, OfficeAddresses } from '../../domain/models/OfficeAddresses';
import type { MachineAddresses } from '../../domain/ports/MachineAddresses';
import { HttpApis } from './HttpApis';

const models = new TestModels();

/** The addresses of an office that listens nowhere: these tests reach their own server on a port of its choosing. */
const silentOffice = () => new OfficeAddresses(mock<MachineAddresses>({ addresses: () => [] }));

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
    const [operations] = await new HttpApis(models.httpApi, silentOffice()).operations(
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
    const [answer] = await new HttpApis(models.httpApi, silentOffice()).call(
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
    const apis = new HttpApis(models.httpApi, silentOffice());
    const impatient = new ImpatientHttpApis(models.httpApi, silentOffice());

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
    const apis = new HttpApis(models.httpApi, silentOffice());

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

  describe('the office’s own address', () => {
    type Sent = {
      readonly url: string;
      readonly method: string;
      readonly authorization?: string;
      readonly body?: string;
      readonly redirect?: string;
    };

    /** HTTP calls answered by script: an answer for each address, and a record of what was sent where. */
    class ScriptedHttpApis extends HttpApis {
      readonly sent: Sent[] = [];

      constructor(private readonly answers: Record<string, () => Response>) {
        super(models.httpApi, listeningOffice());
      }

      protected override async transport(url: string, init: RequestInit): Promise<Response> {
        const authorization = new Headers(init.headers).get('authorization');
        this.sent.push({
          url,
          method: init.method ?? '',
          ...(authorization ? { authorization } : {}),
          ...(typeof init.body === 'string' ? { body: init.body } : {}),
          ...(typeof init.redirect === 'string' ? { redirect: init.redirect } : {}),
        });
        const answer = this.answers[url];
        if (!answer) throw new Error(`no answer for ${url}`);
        return answer();
      }
    }

    const redirect =
      (to: string, status = 302) =>
      () =>
        new Response(null, { status, headers: { location: to } });
    const description = () => new Response(JSON.stringify(SPEC));
    const API = 'https://api.example.com';
    const tracker = rest(`${API}/openapi.json`);
    const refusal = new ConnectorCallFailure(OFFICE_ADDRESS_REFUSAL);
    const urls = (apis: ScriptedHttpApis) => apis.sent.map((one) => one.url);

    it('refuses a connector whose address is the office, and sends nothing', async () => {
      // Arrange
      const apis = new ScriptedHttpApis({});

      // Act
      const [, failure] = await apis.operations(
        rest('http://127.0.0.1:4517/openapi.json'),
        undefined,
      );

      // Assert
      expect({ failure, sent: apis.sent }).toEqual({ failure: refusal, sent: [] });
    });

    it('refuses a redirect to the office, and sends no request to it', async () => {
      // Arrange
      const apis = new ScriptedHttpApis({
        [`${API}/openapi.json`]: redirect('http://127.0.0.1:4517/'),
      });

      // Act
      const [, failure] = await apis.operations(tracker, 'tok');

      // Assert
      expect({ failure, sent: urls(apis) }).toEqual({
        failure: refusal,
        sent: [`${API}/openapi.json`],
      });
    });

    it('checks every hop of a chain, relative ones too, for the call itself as well', async () => {
      // Arrange
      const apis = new ScriptedHttpApis({
        [`${API}/openapi.json`]: description,
        [`${API}/issues`]: redirect('/v2/issues', 301),
        [`${API}/v2/issues`]: redirect('http://[::1]:4517/api/snapshot', 307),
      });

      // Act
      const [, failure] = await apis.call(
        tracker,
        { operation: 'createIssue', input: { body: { title: 'Bug' } } },
        undefined,
      );

      // Assert
      expect({ failure, sent: urls(apis) }).toEqual({
        failure: refusal,
        sent: [`${API}/openapi.json`, `${API}/issues`, `${API}/v2/issues`],
      });
    });

    it('follows redirects by hand, taking the sign-in along only within the same origin', async () => {
      // Arrange
      const apis = new ScriptedHttpApis({
        [`${API}/openapi.json`]: redirect('/v2/openapi.json'),
        [`${API}/v2/openapi.json`]: redirect('https://cdn.example.net/openapi.json'),
        'https://cdn.example.net/openapi.json': description,
      });

      // Act
      const [found] = await apis.operations(tracker, 'tok');

      // Assert
      expect({ found: found?.map((one) => one.name), sent: apis.sent }).toEqual({
        found: ['listIssues', 'createIssue', 'slow'],
        sent: [
          {
            url: `${API}/openapi.json`,
            method: 'GET',
            authorization: 'Bearer tok',
            redirect: 'manual',
          },
          {
            url: `${API}/v2/openapi.json`,
            method: 'GET',
            authorization: 'Bearer tok',
            redirect: 'manual',
          },
          { url: 'https://cdn.example.net/openapi.json', method: 'GET', redirect: 'manual' },
        ],
      });
    });

    it('leaves a sign-in by any header behind on another origin', async () => {
      // Arrange
      const keyed: Connector = {
        ...rest(`${API}/openapi.json`),
        signIn: { kind: 'header', header: 'X-Api-Key' },
      };
      const headers: Record<string, string>[] = [];
      class Keyed extends ScriptedHttpApis {
        protected override async transport(url: string, init: RequestInit): Promise<Response> {
          headers.push(Object.fromEntries(new Headers(init.headers).entries()));
          return super.transport(url, init);
        }
      }
      const apis = new Keyed({
        [`${API}/openapi.json`]: redirect('https://cdn.example.net/openapi.json'),
        'https://cdn.example.net/openapi.json': description,
      });

      // Act
      await apis.operations(keyed, 'secret');

      // Assert
      expect(headers).toEqual([
        { accept: 'application/json', 'x-api-key': 'secret' },
        { accept: 'application/json' },
      ]);
    });

    it.each([301, 302, 303])('turns a POST into a GET without its body on a %s', async (status) => {
      // Arrange
      const apis = new ScriptedHttpApis({
        [`${API}/openapi.json`]: description,
        [`${API}/issues`]: redirect(`${API}/done`, status),
        [`${API}/done`]: () => new Response('ok'),
      });

      // Act
      const [answer] = await apis.call(
        tracker,
        { operation: 'createIssue', input: { body: { title: 'Bug' } } },
        undefined,
      );

      // Assert
      expect({ answer, sent: apis.sent.slice(1).map((one) => [one.method, one.body]) }).toEqual({
        answer: 'ok',
        sent: [
          ['POST', '{"title":"Bug"}'],
          ['GET', undefined],
        ],
      });
    });

    it.each([307, 308])('keeps the method and the body on a %s', async (status) => {
      // Arrange
      const apis = new ScriptedHttpApis({
        [`${API}/openapi.json`]: description,
        [`${API}/issues`]: redirect(`${API}/done`, status),
        [`${API}/done`]: () => new Response('ok'),
      });

      // Act
      await apis.call(
        tracker,
        { operation: 'createIssue', input: { body: { title: 'Bug' } } },
        undefined,
      );

      // Assert
      expect(apis.sent.slice(1).map((one) => [one.method, one.body])).toEqual([
        ['POST', '{"title":"Bug"}'],
        ['POST', '{"title":"Bug"}'],
      ]);
    });

    it('stops after five redirects, at one that leads nowhere, and at one off the web', async () => {
      // Arrange
      const apis = new ScriptedHttpApis({
        [`${API}/openapi.json`]: redirect(`${API}/openapi.json`),
        [`${API}/empty`]: () => new Response(null, { status: 302 }),
        [`${API}/odd`]: redirect('ftp://example.com/x'),
        [`${API}/bad`]: redirect('http://'),
      });

      // Act
      const failures = [
        (await apis.operations(tracker, undefined))[1]?.message,
        (await apis.operations(rest(`${API}/empty`), undefined))[1]?.message,
        (await apis.operations(rest(`${API}/odd`), undefined))[1]?.message,
        (await apis.operations(rest(`${API}/bad`), undefined))[1]?.message,
      ];

      // Assert
      expect({
        failures,
        hops: apis.sent.filter((one) => one.url.endsWith('/openapi.json')).length,
      }).toEqual({
        failures: [
          'The API redirected more than 5 times.',
          '302 : ',
          'The API redirected to an address that is not on the web.',
          'The API redirected to an address that is not on the web.',
        ],
        hops: 6,
      });
    });
  });
});
