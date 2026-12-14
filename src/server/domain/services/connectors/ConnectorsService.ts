import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import {
  type Connector,
  type ConnectorInput,
  changeConnector,
  createConnector,
  described,
  MAX_CONNECTORS,
  mayUse,
} from '../../models/connector/Connector';
import { ConnectorCallFailure } from '../../models/connector/failures/ConnectorCallFailure';
import { ConnectorNotFoundFailure } from '../../models/connector/failures/ConnectorNotFoundFailure';
import { InvalidConnectorFailure } from '../../models/connector/failures/InvalidConnectorFailure';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { ConnectorClients } from '../../ports/ConnectorClients';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { Clock, IdGenerator } from '../../ports/System';
import type { PermissionDesk } from '../tasks/PermissionDesk';
import type { TaskJournal } from '../tasks/TaskJournal';

/** A connection's sign-in, kept apart from it and never shown: the token, key or password itself. */
export type ConnectorSecret = { readonly id: string; readonly value: string };

/** A connection as the office shows it: whether it holds a sign-in, never the sign-in. */
export type ConnectorWithSignIn = Connector & { readonly signedIn: boolean };

type Changed = Result<Connector, InvalidConnectorFailure | ConnectorNotFoundFailure | StorageFailure>;

/** The longest answer an agent gets from one call. */
export const MAX_ANSWER_CHARS = 20_000;

const ASK_OPTIONS = [
  { id: 'allow', name: 'Allow', kind: 'allow_once' },
  { id: 'reject', name: 'Reject', kind: 'reject_once' },
] as const;

/**
 * The office's connections: MCP servers, REST and GraphQL APIs. The user adds each with its sign-in, says what it may do
 * and who may use it; the office looks up what it can do and makes every call itself, signing it in as it goes.
 */
export class ConnectorsService {
  constructor(
    private readonly connectors: Repository<Connector>,
    private readonly secrets: Repository<ConnectorSecret>,
    private readonly clients: ConnectorClients,
    private readonly permissions: Pick<PermissionDesk, 'ask'>,
    private readonly journal: Pick<TaskJournal, 'get'>,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async list(): Promise<Result<readonly ConnectorWithSignIn[], StorageFailure>> {
    const [connectors, failure] = await this.connectors.list();
    if (failure) return Fail(failure);
    const [secrets, secretsFailure] = await this.secrets.list();
    if (secretsFailure) return Fail(secretsFailure);
    const signed = new Set(secrets.map((secret) => secret.id));
    return Ok(connectors.map((connector) => ({ ...connector, signedIn: signed.has(connector.id) })));
  }

  /** Adds a connection with its sign-in, if it has one, and looks up what it can do. */
  async add(
    input: ConnectorInput,
    secret?: string,
  ): Promise<Result<Connector, InvalidConnectorFailure | StorageFailure>> {
    const [all, failure] = await this.connectors.list();
    if (failure) return Fail(failure);
    if (all.length >= MAX_CONNECTORS)
      return Fail(new InvalidConnectorFailure(`The office keeps at most ${MAX_CONNECTORS} connections.`));
    const [connector, invalid] = createConnector({ ...input, id: this.ids.newId(), now: this.clock.now() });
    if (invalid) return Fail(invalid);
    if (taken(all, connector))
      return Fail(new InvalidConnectorFailure(`A connection is already called "${connector.name}".`));
    if (secret?.trim()) {
      const [, secretFailure] = await this.secrets.save({ id: connector.id, value: secret.trim() });
      if (secretFailure) return Fail(secretFailure);
    }
    return this.describe(connector);
  }

  async update(connectorId: string, changes: Partial<ConnectorInput>): Promise<Changed> {
    const [connector, failure] = await this.get(connectorId);
    if (failure) return Fail(failure);
    const [changed, invalid] = changeConnector(connector, changes);
    if (invalid) return Fail(invalid);
    const [all, listFailure] = await this.connectors.list();
    if (listFailure) return Fail(listFailure);
    if (taken(all, changed))
      return Fail(new InvalidConnectorFailure(`A connection is already called "${changed.name}".`));
    return changed.operations.length === 0 ? this.describe(changed) : this.store(changed);
  }

  /** Keeps a new sign-in, or forgets it, and looks again at what the connection can do with it. */
  async signIn(connectorId: string, secret: string | null): Promise<Changed> {
    const [connector, failure] = await this.get(connectorId);
    if (failure) return Fail(failure);
    const value = secret?.trim();
    const kept = value ? this.secrets.save({ id: connectorId, value }) : this.secrets.remove(connectorId);
    const [, secretFailure] = await kept;
    if (secretFailure) return Fail(secretFailure);
    return this.describe(connector);
  }

  /** Looks again at what the connection can do. */
  async refresh(connectorId: string): Promise<Changed> {
    const [connector, failure] = await this.get(connectorId);
    if (failure) return Fail(failure);
    return this.describe(connector);
  }

  async remove(connectorId: string): Promise<Result<void, ConnectorNotFoundFailure | StorageFailure>> {
    const [, failure] = await this.get(connectorId);
    if (failure) return Fail(failure);
    const [, secretFailure] = await this.secrets.remove(connectorId);
    if (secretFailure) return Fail(secretFailure);
    const [, removeFailure] = await this.connectors.remove(connectorId);
    if (removeFailure) return Fail(removeFailure);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /** The connections a task's person may use. */
  async usable(taskId: string): Promise<Result<readonly Connector[], StorageFailure>> {
    const task = this.journal.get(taskId);
    const [all, failure] = await this.connectors.list();
    if (failure) return Fail(failure);
    return Ok(task ? all.filter((connector) => mayUse(connector, task.agentTypeId)) : []);
  }

  /**
   * Calls an operation of a connection for a task's person. An operation that changes something is refused while writes
   * are off, and otherwise waits for the user's OK as the floor's dial says for the network.
   */
  async call(
    taskId: string,
    name: string,
    operation: string,
    input: Readonly<Record<string, unknown>>,
  ): Promise<Result<string, ConnectorCallFailure | StorageFailure>> {
    const [usable, failure] = await this.usable(taskId);
    if (failure) return Fail(failure);
    const connector = usable.find((each) => each.name.toLowerCase() === name.trim().toLowerCase());
    if (!connector) return Fail(new ConnectorCallFailure(`There is no connection called "${name}" that you may use.`));
    const known = connector.operations.find((each) => each.name === operation);
    if (!known) {
      return Fail(
        new ConnectorCallFailure(
          `"${connector.name}" has no operation "${operation}"; list the connections to see what it can do.`,
        ),
      );
    }
    if (known.write && connector.writes === 'off') {
      return Fail(
        new ConnectorCallFailure(
          `"${connector.name}" may only read: "${operation}" changes something, and its writes are off.`,
        ),
      );
    }
    if (known.write && !(await this.allowed(taskId, connector, operation, input))) {
      return Fail(new ConnectorCallFailure(`The user did not allow "${operation}" on "${connector.name}".`));
    }
    const [secret, secretFailure] = await this.secrets.get(connector.id);
    if (secretFailure) return Fail(secretFailure);
    const [answer, callFailure] = await this.clients.call(connector, { operation, input }, secret?.value);
    const [, saveFailure] = await this.store({ ...connector, lastUsedAt: this.clock.now() });
    if (saveFailure) return Fail(saveFailure);
    if (callFailure) return Fail(callFailure);
    return Ok(
      answer.length > MAX_ANSWER_CHARS
        ? `${answer.slice(0, MAX_ANSWER_CHARS)}\n[cut at ${MAX_ANSWER_CHARS} characters]`
        : answer,
    );
  }

  private async allowed(
    taskId: string,
    connector: Connector,
    operation: string,
    input: Readonly<Record<string, unknown>>,
  ): Promise<boolean> {
    const decision = await this.permissions.ask(taskId, {
      id: `connector-${this.ids.newId()}`,
      title: `${connector.name}: ${operation}`,
      toolKind: 'fetch',
      detail: JSON.stringify(input).slice(0, 2000),
      options: ASK_OPTIONS,
    });
    return decision.outcome === 'selected' && decision.optionId === 'allow';
  }

  private async describe(connector: Connector): Promise<Result<Connector, StorageFailure>> {
    const [secret, failure] = await this.secrets.get(connector.id);
    if (failure) return Fail(failure);
    const found = await this.clients.operations(connector, secret?.value);
    return this.store(described(connector, found));
  }

  private async get(connectorId: string): Promise<Result<Connector, ConnectorNotFoundFailure | StorageFailure>> {
    const [connector, failure] = await this.connectors.get(connectorId);
    if (failure) return Fail(failure);
    return connector ? Ok(connector) : Fail(new ConnectorNotFoundFailure(connectorId));
  }

  private async store(connector: Connector): Promise<Result<Connector, StorageFailure>> {
    const [, failure] = await this.connectors.save(connector);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(connector);
  }
}

function taken(all: readonly Connector[], connector: Connector): boolean {
  return all.some((each) => each.id !== connector.id && each.name.toLowerCase() === connector.name.toLowerCase());
}
