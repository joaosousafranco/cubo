import type { Connector } from '../../domain/models/connector/Connector';
import type { ConnectorCall, ConnectorClients } from '../../domain/ports/ConnectorClients';

/** Sends each connection to what reaches its kind: APIs over HTTP, MCP servers through an MCP client. */
export class ConnectorClientsByKind implements ConnectorClients {
  constructor(
    private readonly apis: ConnectorClients,
    private readonly mcp: ConnectorClients,
  ) {}

  operations(connector: Connector, secret: string | undefined) {
    return this.of(connector).operations(connector, secret);
  }

  call(connector: Connector, call: ConnectorCall, secret: string | undefined) {
    return this.of(connector).call(connector, call, secret);
  }

  private of(connector: Connector): ConnectorClients {
    return connector.kind === 'openapi' || connector.kind === 'graphql' ? this.apis : this.mcp;
  }
}
