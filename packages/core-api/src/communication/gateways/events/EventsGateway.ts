import type { IncomingMessage } from 'node:http';
import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import { type OnGatewayConnection, WebSocketGateway } from '@nestjs/websockets';
import { WebSocket } from 'ws';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeQueries } from '../../../domain/services/office-queries/OfficeQueries';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RequestGuard } from '../../middlewares/request-guard/RequestGuard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEventHub } from './OfficeEventHub';

/** Closes a socket the request guard refused: a wrong host or a missing token. */
const POLICY_VIOLATION = 1008;

/**
 * `WS /api/events`: each client gets the office's snapshot, then its events as they happen, until it closes. The upgrade
 * request never passes through the HTTP middleware, so the guard checks its host and token here.
 */
@WebSocketGateway({ path: '/api/events' })
export class EventsGateway implements OnGatewayConnection {
  constructor(
    private readonly hub: OfficeEventHub,
    private readonly queries: OfficeQueries,
    private readonly guard: RequestGuard,
  ) {}

  async handleConnection(client: WebSocket, request: IncomingMessage): Promise<void> {
    const verdict = await this.guard.check({
      host: request.headers.host,
      url: request.url ?? '/',
      authorization: request.headers.authorization,
      origin: request.headers.origin,
      upgrade: request.headers.upgrade,
    });
    if (verdict !== 'allowed') {
      client.close(POLICY_VIOLATION, verdict);
      return;
    }
    // It may have gone while the guard read the token.
    if (client.readyState !== WebSocket.OPEN) return;
    const send = (event: ServerEvent): void => client.send(JSON.stringify(event));
    const unsubscribe = this.hub.subscribe(send);
    client.on('close', unsubscribe);
    const [snapshot] = await this.queries.snapshot();
    if (snapshot) send({ type: 'snapshot', snapshot });
  }
}
