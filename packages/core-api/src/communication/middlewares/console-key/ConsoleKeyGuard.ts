import { KEY_WHEN_SENSITIVE } from '@cubo/contract/contract/CommandApproval';
import { CONSOLE_KEY_HEADER } from '@cubo/contract/kernel/ConsoleKey';
import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsoleOrigins } from '../../../domain/models/ConsoleOrigins';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SecurityLog } from '../../../domain/ports/SecurityLog';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConsolePairing } from '../../../domain/services/console-pairing/ConsolePairing';
import { ConsoleKeyRequiredException } from './ConsoleKeyRequiredException';
import { type ConsoleKeyNeed, NEEDS_CONSOLE_KEY } from './needs-console-key.decorator';

/** What the guard found out about the request, for the handlers that mark what did not come from the console. */
export const FROM_CONSOLE = 'fromConsole';

/**
 * Whether a request comes from a paired console: it carries a key the office holds, from a page of the console's own
 * origin. A route marked with `NeedsConsoleKey` is refused without it (403, `ConsoleKeyRequiredFailure`); the office's
 * token alone, which agents can read, is not enough. Every request is told apart, so a handler can mark what came from
 * somewhere else. The log holds the command, the verdict and who asked, never a key or a token.
 */
@Injectable()
export class ConsoleKeyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly pairing: ConsolePairing,
    private readonly origins: ConsoleOrigins,
    private readonly log: SecurityLog,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const fromConsole =
      this.pairing.holds(request.header(CONSOLE_KEY_HEADER)) &&
      this.origins.allows(request.header('origin'), request.header('host'));
    http.getResponse<Response>().locals[FROM_CONSOLE] = fromConsole;
    const need = this.reflector.get<ConsoleKeyNeed | undefined>(
      NEEDS_CONSOLE_KEY,
      context.getHandler(),
    );
    if (!need || (need.when === 'sensitive' && !this.sensitive(need.command, request.body)))
      return true;
    this.log.approval({
      command: need.command ?? request.path,
      verdict: fromConsole ? 'allowed' : 'refused',
      by: fromConsole ? 'console-session' : 'token-only',
    });
    if (!fromConsole) throw new ConsoleKeyRequiredException();
    return true;
  }

  /**
   * Whether the input of a command that needs the key only for some inputs is one of them. A command with no rule
   * for it, or a body that is not an object, is taken as sensitive: the key is asked for.
   */
  private sensitive(command: string | undefined, body: unknown): boolean {
    const rule = command === undefined ? undefined : KEY_WHEN_SENSITIVE[command];
    if (!rule) return true;
    return typeof body === 'object' && body !== null ? rule(body) : false;
  }
}
