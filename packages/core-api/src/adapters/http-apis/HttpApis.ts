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
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OFFICE_ADDRESS_REFUSAL, OfficeAddresses } from '../../domain/models/OfficeAddresses';
import type { ConnectorCall, ConnectorClients } from '../../domain/ports/ConnectorClients';

/** How long a call to an API may take. */
export const API_TIMEOUT_MS = 30_000;

/** How many redirects a call follows. */
const MAX_REDIRECTS = 5;
const REDIRECTS = [301, 302, 303, 307, 308];
/** All a redirect to another origin takes along: the connector's sign-in, whatever header carries it, stays behind. */
const TRAVELS = ['accept', 'content-type'];

/** The longest error an API sends back that an agent reads. */
const ERROR_CHARS = 500;

/**
 * REST APIs, from their OpenAPI description, and GraphQL APIs, over HTTP. A REST API's description is read again for
 * every call, so a changed API never gets a stale request.
 */
@Injectable()
export class HttpApis implements ConnectorClients {
  constructor(
    private readonly httpApi: HttpApi,
    private readonly office: OfficeAddresses,
  ) {}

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

  /** One HTTP request, with the redirect left to the caller. */
  protected transport(url: string, init: RequestInit): Promise<Response> {
    return fetch(url, init);
  }

  /**
   * The call, following redirects by hand so that every address it goes to, the first and each one a redirect names, is
   * checked against the office's own: an API cannot lead an agent's call to the office.
   */
  private async send(request: ApiRequest): Promise<Result<string, ConnectorCallFailure>> {
    const signal = AbortSignal.timeout(this.timeoutMs);
    let { url, method, headers, body } = request;
    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        if (this.office.refuses(url)) return Fail(new ConnectorCallFailure(OFFICE_ADDRESS_REFUSAL));
        const response = await this.transport(url, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
          redirect: 'manual',
          signal,
        });
        const location = REDIRECTS.includes(response.status)
          ? response.headers.get('location')
          : null;
        if (location === null) return this.answer(response);
        void response.body?.cancel();
        const next = URL.parse(location, url);
        if (!next || !['http:', 'https:'].includes(next.protocol)) {
          return Fail(
            new ConnectorCallFailure('The API redirected to an address that is not on the web.'),
          );
        }
        if (next.origin !== new URL(url).origin) headers = this.withoutSignIn(headers);
        if (response.status === 303 || (response.status <= 302 && method === 'POST')) {
          method = 'GET';
          body = undefined;
        }
        url = next.href;
      }
      return Fail(new ConnectorCallFailure(`The API redirected more than ${MAX_REDIRECTS} times.`));
    } catch (error) {
      return Fail(
        new ConnectorCallFailure(`Could not reach ${new URL(url).host}: ${String(error)}`),
      );
    }
  }

  private async answer(response: Response): Promise<Result<string, ConnectorCallFailure>> {
    const text = await response.text();
    if (!response.ok) {
      return Fail(
        new ConnectorCallFailure(
          `${response.status} ${response.statusText}: ${text.slice(0, ERROR_CHARS)}`,
        ),
      );
    }
    return Ok(text);
  }

  private withoutSignIn(headers: Record<string, string>): Record<string, string> {
    return Object.fromEntries(
      Object.entries(headers).filter(([name]) => TRAVELS.includes(name.toLowerCase())),
    );
  }
}
