import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RequestGuard } from './RequestGuard';

/**
 * Runs the request guard on every HTTP request, matched by a route or not. The WebSocket upgrade never passes through
 * here: `EventsGateway` asks the guard itself.
 */
@Injectable()
export class RequestGuardMiddleware implements NestMiddleware {
  constructor(private readonly guard: RequestGuard) {}

  async use(request: Request, response: Response, next: NextFunction): Promise<void> {
    const verdict = await this.guard.check({
      method: request.method,
      host: request.headers.host,
      url: request.originalUrl,
      authorization: request.headers.authorization,
      origin: request.headers.origin,
    });
    if (verdict === 'wrong-host') {
      response.status(421).json({ name: 'WrongHostFailure' });
      return;
    }
    if (verdict === 'wrong-origin') {
      response.status(403).json({ name: 'WrongOriginFailure' });
      return;
    }
    if (verdict === 'unauthorized') {
      response.status(401).json({ name: 'UnauthorizedFailure' });
      return;
    }
    next();
  }
}
