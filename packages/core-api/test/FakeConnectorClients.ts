import type { ConnectorOperation } from '@cubo/contract/kernel/Connectors';
import { Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { Connector } from '../src/domain/models/Connector';
import type { ConnectorCallFailure } from '../src/domain/models/ConnectorCallFailure';
import type { ConnectorCall, ConnectorClients } from '../src/domain/ports/ConnectorClients';

/** Connections that answer from memory: each lists what a test gives it, and records every call. */
export class FakeConnectorClients implements ConnectorClients {
  found: Result<readonly ConnectorOperation[], ConnectorCallFailure> = Ok([
    { name: 'list_issues', description: 'Lists issues', write: false },
    { name: 'create_issue', description: 'Creates an issue', write: true },
  ]);
  answer: Result<string, ConnectorCallFailure> = Ok('[]');
  readonly calls: {
    readonly connector: string;
    readonly call: ConnectorCall;
    readonly secret?: string;
  }[] = [];

  /** Each time the office looked up what a connection can do, and the sign-in it used. */
  readonly described: { readonly connector: string; readonly secret?: string }[] = [];

  async operations(
    connector: Connector,
    secret: string | undefined,
  ): Promise<Result<readonly ConnectorOperation[], ConnectorCallFailure>> {
    this.described.push({ connector: connector.name, ...(secret ? { secret } : {}) });
    return this.found;
  }

  async call(
    connector: Connector,
    call: ConnectorCall,
    secret: string | undefined,
  ): Promise<Result<string, ConnectorCallFailure>> {
    this.calls.push({ connector: connector.name, call, ...(secret ? { secret } : {}) });
    return this.answer;
  }
}
