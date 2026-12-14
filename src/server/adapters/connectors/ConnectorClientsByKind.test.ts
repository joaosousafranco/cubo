import { Ok } from '@jsfsi-core/ts-crossplatform';

import type { Connector } from '../../domain/models/connector/Connector';
import type { ConnectorClients } from '../../domain/ports/ConnectorClients';
import { ConnectorClientsByKind } from './ConnectorClientsByKind';

const named = (name: string): ConnectorClients => ({
  operations: async () => Ok([{ name, description: '', write: false }]),
  call: async () => Ok(name),
});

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
    const clients = new ConnectorClientsByKind(named('apis'), named('mcp'));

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
