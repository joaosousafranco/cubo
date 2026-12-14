import { Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { ConnectorOperation } from '#shared/kernel/Connectors';

import type { Connector } from '../domain/models/connector/Connector';
import type { ConnectorCallFailure } from '../domain/models/connector/failures/ConnectorCallFailure';
import type { ConnectorCall, ConnectorClients } from '../domain/ports/ConnectorClients';

/** Connections that answer from memory: each lists what a test gives it, and records every call. */
export class FakeConnectorClients implements ConnectorClients {
  found: Result<readonly ConnectorOperation[], ConnectorCallFailure> = Ok([
    { name: 'list_issues', description: 'Lists issues', write: false },
    { name: 'create_issue', description: 'Creates an issue', write: true },
  ]);
  answer: Result<string, ConnectorCallFailure> = Ok('[]');
  readonly calls: { readonly connector: string; readonly call: ConnectorCall; readonly secret?: string }[] = [];

  async operations(): Promise<Result<readonly ConnectorOperation[], ConnectorCallFailure>> {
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
