import { Injectable } from '@nestjs/common';

import type { Connector } from '../../domain/models/Connector';
import type { ConnectorCall, ConnectorClients } from '../../domain/ports/ConnectorClients';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HttpApis } from '../http-apis/HttpApis';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { McpConnections } from '../mcp-connections/McpConnections';

/** Sends each connection to what reaches its kind: APIs over HTTP, MCP servers through an MCP client. */
@Injectable()
export class ConnectorClientsByKind implements ConnectorClients {
  constructor(
    private readonly apis: HttpApis,
    private readonly mcp: McpConnections,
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
