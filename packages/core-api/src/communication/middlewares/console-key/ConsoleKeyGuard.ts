import { LOOSER_RUN_MODES } from '@cubo/contract/contract/CommandApproval';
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
    if (!need || (need.when === 'looser' && !this.loosens(request.body))) return true;
    this.log.approval({
      command: need.command ?? request.path,
      verdict: fromConsole ? 'allowed' : 'refused',
      by: fromConsole ? 'console-session' : 'token-only',
    });
    if (!fromConsole) throw new ConsoleKeyRequiredException();
    return true;
  }

  /** A body that sets a looser run mode, or lets the office accept the work. */
  private loosens(body: unknown): boolean {
    if (typeof body !== 'object' || body === null) return false;
    const runMode: unknown = Reflect.get(body, 'runMode');
    return (
      (typeof runMode === 'string' && LOOSER_RUN_MODES.includes(runMode)) ||
      Reflect.get(body, 'finishOnItsOwn') === true
    );
  }
}
