import { Injectable } from '@nestjs/common';

import type { PackageManager } from './ToolCatalogue';

/**
 * Where *Approve install* is offered: only where it has been tried on a real system. Everywhere else the person copies
 * the command and runs it. Add a line here only after such a try.
 */
export const APPROVE_INSTALL_SYSTEMS: readonly {
  readonly platform: NodeJS.Platform;
  readonly method: PackageManager;
}[] = [{ platform: 'darwin', method: 'brew' }];

/** Whether the office may run an install of this manager on this system. */
@Injectable()
export class TestedInstalls {
  offers(platform: NodeJS.Platform, method: PackageManager): boolean {
    return APPROVE_INSTALL_SYSTEMS.some(
      (system) => system.platform === platform && system.method === method,
    );
  }
}
