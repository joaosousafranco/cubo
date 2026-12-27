import { homedir, userInfo } from 'node:os';

import { Injectable } from '@nestjs/common';

import type { Account } from '../../domain/models/InstallerOutput';
import type { AccountDetails } from '../../domain/ports/AccountDetails';

/** The home folder and user name the system gives for the office's account. */
@Injectable()
export class NodeAccountDetails implements AccountDetails {
  protected readonly name = (): string => userInfo().username;

  account(): Account {
    return { home: homedir(), user: this.userName() };
  }

  /** `userInfo` throws for an account with no entry, as a container may run. */
  private userName(): string {
    try {
      return this.name();
    } catch {
      return '';
    }
  }
}
