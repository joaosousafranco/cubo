import { SetMetadata } from '@nestjs/common';

export const NEEDS_CONSOLE_KEY = 'cubo:needs-console-key';

/** What a route says about the paired console: whether it always needs it, or only when the request loosens what agents may do. */
export type ConsoleKeyNeed = {
  readonly when: 'always' | 'looser';
  /** The name the security log gives the request; left out, its path. */
  readonly command?: string;
};

/**
 * The route needs the paired console's key as well as the office's token. Commands get it through `Command`, from
 * `COMMAND_APPROVAL`; a route that is not a command (a source's secret, a proposal's approval) asks for it here.
 */
export const NeedsConsoleKey = (need: ConsoleKeyNeed = { when: 'always' }): MethodDecorator =>
  SetMetadata(NEEDS_CONSOLE_KEY, need);
