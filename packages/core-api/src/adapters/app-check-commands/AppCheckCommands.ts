import { Injectable } from '@nestjs/common';

import type { AppCommands } from '../../domain/ports/AppCommands';
import { ShellCheckCommands } from '../shell-check-commands/ShellCheckCommands';

/** An app's commands, through the system shell as checks run, with no limit on what they print: all of it reaches the app. */
@Injectable()
export class AppCheckCommands extends ShellCheckCommands implements AppCommands {
  protected override readonly maxOutput = Number.POSITIVE_INFINITY;
}
