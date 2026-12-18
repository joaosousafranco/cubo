import { TestModels } from '../../../test/TestModels';
import { ConnectorCallFailure } from './ConnectorCallFailure';
import { GRAPHQL_OPERATIONS } from './HttpApi';

const models = new TestModels();

const SPEC = JSON.stringify({
  servers: [{ url: '/v1/' }],
  paths: {
    '/issues': {
      parameters: [],
      get: { operationId: 'listIssues', summary: 'Lists issues' },
      post: { operationId: 'createIssue', description: 'Creates an issue' },
    },
    '/issues/{id}/comments': { delete: {}, put: 'not an operation' },
  },
});
const URL_OF_SPEC = 'https://tracker.example.com/api/openapi.json';
const [document] = models.httpApi.readDescription(SPEC);

describe('HttpApi', () => {
  it('signs a call in with a bearer token or a header of its own, and not at all otherwise', () => {
    // Act
    const headers = [
      models.httpApi.signInHeaders({ kind: 'bearer' }, 'tok'),
      models.httpApi.signInHeaders({ kind: 'header', header: 'X-Api-Key' }, 'key'),
      models.httpApi.signInHeaders({ kind: 'env', variable: 'TOKEN' }, 'tok'),
      models.httpApi.signInHeaders({ kind: 'bearer' }, undefined),
    ];

    // Assert
    expect(headers).toEqual([{ Authorization: 'Bearer tok' }, { 'X-Api-Key': 'key' }, {}, {}]);
  });

  it('reads an OpenAPI description, and says when the address gives something else', () => {
    // Act
    const [, notJson] = models.httpApi.readDescription('<html>');
    const [, noPaths] = models.httpApi.readDescription('{"openapi":"3.1.0"}');

    // Assert
    expect({ read: document?.servers, notJson, noPaths }).toEqual({
      read: [{ url: '/v1/' }],
      notJson: new ConnectorCallFailure(
        'The address does not give an OpenAPI description in JSON.',
      ),
      noPaths: new ConnectorCallFailure(
        'The address does not give an OpenAPI description with paths.',
      ),
    });
  });

  it('lists each operation, named by its id or its method and path, writing unless it only reads', () => {
    // Act
    const operations = models.httpApi.apiOperations(document!);

    // Assert
    expect(operations).toEqual([
      { name: 'listIssues', description: 'Lists issues', write: false },
      { name: 'createIssue', description: 'Creates an issue', write: true },
      { name: 'DELETE /issues/{id}/comments', description: '', write: true },
    ]);
  });

  describe('apiRequest', () => {
    it('builds the request on the API’s server, with the path filled in, the query and a JSON body', () => {
      // Act
      const [request] = models.httpApi.apiRequest(
        document!,
        URL_OF_SPEC,
        {
          operation: 'DELETE /issues/{id}/comments',
          input: { path: { id: 'a b' }, query: { all: true, n: 2 }, body: { why: 'spam' } },
        },
        { Authorization: 'Bearer tok' },
      );

      // Assert
      expect(request).toEqual({
        method: 'DELETE',
        url: 'https://tracker.example.com/v1/issues/a%20b/comments?all=true&n=2',
        headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
        body: '{"why":"spam"}',
      });
    });

    it('uses the description’s own site without a server, and sends no body when given none', () => {
      // Arrange
      const [bare] = models.httpApi.readDescription(
        '{"paths":{"/ping":{"get":{"operationId":"ping"}}}}',
      );

      // Act
      const [request] = models.httpApi.apiRequest(
        bare!,
        URL_OF_SPEC,
        { operation: 'ping', input: {} },
        {},
      );

      // Assert
      expect(request).toEqual({
        method: 'GET',
        url: 'https://tracker.example.com/ping',
        headers: {},
      });
    });

    it('refuses an operation the API no longer describes, input that is not objects and a missing path part', () => {
      // Act
      const failures = [
        models.httpApi.apiRequest(document!, URL_OF_SPEC, { operation: 'gone', input: {} }, {})[1],
        models.httpApi.apiRequest(
          document!,
          URL_OF_SPEC,
          { operation: 'listIssues', input: { query: 'state=open' } },
          {},
        )[1],
        models.httpApi.apiRequest(
          document!,
          URL_OF_SPEC,
          { operation: 'DELETE /issues/{id}/comments', input: {} },
          {},
        )[1],
      ];

      // Assert
      expect(failures).toEqual([
        new ConnectorCallFailure('The API describes no operation "gone" any more.'),
        new ConnectorCallFailure('Give "path", "query" and "body" as objects.'),
        new ConnectorCallFailure('Give path.id for "DELETE /issues/{id}/comments".'),
      ]);
    });
  });

  describe('graphqlRequest', () => {
    it('posts a query or a mutation with its variables', () => {
      // Act
      const [request] = models.httpApi.graphqlRequest(
        'https://api.example.com/graphql',
        {
          operation: 'mutation',
          input: { query: 'mutation { close(id: $id) }', variables: { id: 1 } },
        },
        { 'X-Api-Key': 'key' },
      );

      // Assert
      expect({
        request,
        operations: GRAPHQL_OPERATIONS.map(({ name, write }) => [name, write]),
      }).toEqual({
        request: {
          method: 'POST',
          url: 'https://api.example.com/graphql',
          headers: { 'X-Api-Key': 'key', 'Content-Type': 'application/json' },
          body: '{"query":"mutation { close(id: $id) }","variables":{"id":1}}',
        },
        operations: [
          ['query', false],
          ['mutation', true],
        ],
      });
    });

    it('refuses a mutation sent as a query, and a call without its text', () => {
      // Act
      const failures = [
        models.httpApi.graphqlRequest(
          'https://api.example.com/graphql',
          { operation: 'query', input: { query: ' mutation { x }' } },
          {},
        )[1],
        models.httpApi.graphqlRequest(
          'https://api.example.com/graphql',
          { operation: 'query', input: {} },
          {},
        )[1],
      ];

      // Assert
      expect(failures).toEqual([
        new ConnectorCallFailure(
          'A mutation changes something: call the "mutation" operation for it.',
        ),
        new ConnectorCallFailure('Give the GraphQL text as "query".'),
      ]);
    });
  });
});
