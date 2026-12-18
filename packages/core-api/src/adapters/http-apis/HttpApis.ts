import type { ConnectorOperation } from '@cubo/contract/kernel/Connectors';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { Connector } from '../../domain/models/Connector';
import { ConnectorCallFailure } from '../../domain/models/ConnectorCallFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type ApiDescription,
  type ApiRequest,
  GRAPHQL_OPERATIONS,
  HttpApi,
} from '../../domain/models/HttpApi';
import type { ConnectorCall, ConnectorClients } from '../../domain/ports/ConnectorClients';

/** How long a call to an API may take. */
export const API_TIMEOUT_MS = 30_000;

/** The longest error an API sends back that an agent reads. */
const ERROR_CHARS = 500;

/**
 * REST APIs, from their OpenAPI description, and GraphQL APIs, over HTTP. A REST API's description is read again for
 * every call, so a changed API never gets a stale request.
 */
@Injectable()
export class HttpApis implements ConnectorClients {
  constructor(private readonly httpApi: HttpApi) {}

  protected readonly timeoutMs: number = API_TIMEOUT_MS;

  async operations(
    connector: Connector,
    secret: string | undefined,
  ): Promise<Result<readonly ConnectorOperation[], ConnectorCallFailure>> {
    if (connector.kind === 'graphql') return Ok(GRAPHQL_OPERATIONS);
    const [document, failure] = await this.description(connector, secret);
    return failure ? Fail(failure) : Ok(this.httpApi.apiOperations(document));
  }

  async call(
    connector: Connector,
    call: ConnectorCall,
    secret: string | undefined,
  ): Promise<Result<string, ConnectorCallFailure>> {
    const headers = this.httpApi.signInHeaders(connector.signIn, secret);
    if (connector.kind === 'graphql') {
      const [request, invalid] = this.httpApi.graphqlRequest(connector.address, call, headers);
      return invalid ? Fail(invalid) : this.send(request);
    }
    const [document, failure] = await this.description(connector, secret);
    if (failure) return Fail(failure);
    const [request, invalid] = this.httpApi.apiRequest(document, connector.address, call, headers);
    return invalid ? Fail(invalid) : this.send(request);
  }

  private async description(
    connector: Connector,
    secret: string | undefined,
  ): Promise<Result<ApiDescription, ConnectorCallFailure>> {
    const [text, failure] = await this.send({
      method: 'GET',
      url: connector.address,
      headers: {
        ...this.httpApi.signInHeaders(connector.signIn, secret),
        Accept: 'application/json',
      },
    });
    return failure ? Fail(failure) : this.httpApi.readDescription(text);
  }

  private async send(request: ApiRequest): Promise<Result<string, ConnectorCallFailure>> {
    try {
      const response = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        ...(request.body === undefined ? {} : { body: request.body }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      const text = await response.text();
      if (!response.ok) {
        return Fail(
          new ConnectorCallFailure(
            `${response.status} ${response.statusText}: ${text.slice(0, ERROR_CHARS)}`,
          ),
        );
      }
      return Ok(text);
    } catch (error) {
      return Fail(
        new ConnectorCallFailure(`Could not reach ${new URL(request.url).host}: ${String(error)}`),
      );
    }
  }
}
