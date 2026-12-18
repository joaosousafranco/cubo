import type { ConnectorOperation } from '@cubo/contract/kernel/Connectors';
import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { Connector } from '../models/Connector';
import type { ConnectorCallFailure } from '../models/ConnectorCallFailure';

/** An operation an agent asked for, and what it gave it. */
export type ConnectorCall = {
  readonly operation: string;
  readonly input: Readonly<Record<string, unknown>>;
};

/**
 * Reaches connections for the office: what each can do, and a call to one of its operations. The sign-in comes with every
 * request and is never kept.
 */
export abstract class ConnectorClients {
  abstract operations(
    connector: Connector,
    secret: string | undefined,
  ): Promise<Result<readonly ConnectorOperation[], ConnectorCallFailure>>;
  abstract call(
    connector: Connector,
    call: ConnectorCall,
    secret: string | undefined,
  ): Promise<Result<string, ConnectorCallFailure>>;
}
