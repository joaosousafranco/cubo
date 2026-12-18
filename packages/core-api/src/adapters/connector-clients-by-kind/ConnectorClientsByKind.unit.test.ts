import { mock, Ok } from '@jsfsi-core/ts-crossplatform';

import type { Connector } from '../../domain/models/Connector';
import type { HttpApis } from '../http-apis/HttpApis';
import type { McpConnections } from '../mcp-connections/McpConnections';
import { ConnectorClientsByKind } from './ConnectorClientsByKind';

const named = {
  operations: (name: string) => async () => Ok([{ name, description: '', write: false }]),
  call: (name: string) => async () => Ok(name),
};

const of = (kind: Connector['kind']): Connector => ({
  id: kind,
  name: kind,
  kind,
  address: 'https://x.example.com',
  signIn: { kind: 'none' },
  writes: 'off',
  operations: [],
  createdAt: '2026-12-12T10:00:00.000Z',
});

describe('ConnectorClientsByKind', () => {
  it('reaches APIs over HTTP and MCP servers through the MCP client', async () => {
    // Arrange
    const clients = new ConnectorClientsByKind(
      mock<HttpApis>({ operations: named.operations('apis'), call: named.call('apis') }),
      mock<McpConnections>({ operations: named.operations('mcp'), call: named.call('mcp') }),
    );

    // Act
    const reached = await Promise.all(
      (['openapi', 'graphql', 'mcpStdio', 'mcpHttp'] as const).map(async (kind) => [
        (await clients.operations(of(kind), undefined))[0]?.[0]?.name,
        (await clients.call(of(kind), { operation: 'x', input: {} }, undefined))[0],
      ]),
    );

    // Assert
    expect(reached).toEqual([
      ['apis', 'apis'],
      ['apis', 'apis'],
      ['mcp', 'mcp'],
      ['mcp', 'mcp'],
    ]);
  });
});
