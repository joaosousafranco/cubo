import type { Account } from '../models/InstallerOutput';

/** The account the office runs as, so that what a program printed can be shown without its home folder or name. */
export abstract class AccountDetails {
  abstract account(): Account;
}
