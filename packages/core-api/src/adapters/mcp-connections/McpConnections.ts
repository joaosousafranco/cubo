import type { ConnectorOperation } from '@cubo/contract/kernel/Connectors';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { Injectable } from '@nestjs/common';
import type { Connector } from '../../domain/models/Connector';
import { ConnectorCallFailure } from '../../domain/models/ConnectorCallFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorRules } from '../../domain/models/ConnectorRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HttpApi } from '../../domain/models/HttpApi';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OFFICE_ADDRESS_REFUSAL, OfficeAddresses } from '../../domain/models/OfficeAddresses';
import type { ConnectorCall, ConnectorClients } from '../../domain/ports/ConnectorClients';

/** How long the office waits for an MCP server to start and answer. */
export const MCP_TIMEOUT_MS = 30_000;

/**
 * MCP servers the office reaches as a client: one it starts (stdio), the sign-in in a variable only that server reads, or
 * one it calls over HTTP, signed in on each request. Each call connects, asks and disconnects, so nothing is kept open.
 */
@Injectable()
export class McpConnections implements ConnectorClients {
  constructor(
    private readonly httpApi: HttpApi,
    private readonly connectorRules: ConnectorRules,
    private readonly office: OfficeAddresses,
  ) {}

  protected readonly timeoutMs: number = MCP_TIMEOUT_MS;

  operations(
    connector: Connector,
    secret: string | undefined,
  ): Promise<Result<readonly ConnectorOperation[], ConnectorCallFailure>> {
    return this.with(connector, secret, async (client) => {
      const { tools } = await client.listTools(undefined, { timeout: this.timeoutMs });
      return Ok(
        tools.map((tool) => ({
          name: tool.name,
          description: tool.description ?? '',
          write: tool.annotations?.readOnlyHint !== true,
        })),
      );
    });
  }

  call(
    connector: Connector,
    call: ConnectorCall,
    secret: string | undefined,
  ): Promise<Result<string, ConnectorCallFailure>> {
    return this.with(connector, secret, async (client) => {
      const result = await client.callTool(
        { name: call.operation, arguments: { ...call.input } },
        { timeout: this.timeoutMs },
      );
      const text = result.content
        .flatMap((part) => (part.type === 'text' ? [part.text] : [`[${part.type}]`]))
        .join('\n');
      return result.isError ? Fail(new ConnectorCallFailure(text)) : Ok(text);
    });
  }

  /** One HTTP request, with redirects left to the SDK. */
  protected fetching(url: string | URL, init?: RequestInit): Promise<Response> {
    return fetch(url, init);
  }

  /**
   * Every request of an HTTP connector goes through here, each hop of a redirect the SDK follows included, so none
   * reaches the office. The SDK follows only a redirect within the origin it called, so the sign-in never leaves it.
   */
  private readonly guarded = (url: string | URL, init?: RequestInit): Promise<Response> =>
    this.office.refuses(String(url))
      ? Promise.reject(new Error(OFFICE_ADDRESS_REFUSAL))
      : this.fetching(url, init);

  private async with<T>(
    connector: Connector,
    secret: string | undefined,
    use: (client: Client) => Promise<Result<T, ConnectorCallFailure>>,
  ): Promise<Result<T, ConnectorCallFailure>> {
    const client = new Client({ name: 'office', version: '1.0.0' });
    try {
      await client.connect(this.transport(connector, secret), { timeout: this.timeoutMs });
      return await use(client);
    } catch (error) {
      return Fail(new ConnectorCallFailure(`${connector.name} did not answer: ${String(error)}`));
    } finally {
      await client.close();
    }
  }

  private transport(connector: Connector, secret: string | undefined) {
    if (connector.kind !== 'mcpStdio') {
      return new StreamableHTTPClientTransport(new URL(connector.address), {
        requestInit: { headers: this.httpApi.signInHeaders(connector.signIn, secret) },
        fetch: this.guarded,
        redirectPolicy: 'same-origin',
      });
    }
    const words = this.connectorRules.splitCommand(connector.address);
    const env =
      connector.signIn.kind === 'env' && secret ? { [connector.signIn.variable]: secret } : {};
    return new StdioClientTransport({
      command: words[0]!,
      args: words.slice(1),
      env: { ...getDefaultEnvironment(), ...env },
      stderr: 'ignore',
    });
  }
}
