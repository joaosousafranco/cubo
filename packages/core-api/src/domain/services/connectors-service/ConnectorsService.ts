import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorSecretsRepository } from '../../../repositories/connector-secrets-repository/ConnectorSecretsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorsRepository } from '../../../repositories/connectors-repository/ConnectorsRepository';
import { type Connector, type ConnectorInput, MAX_CONNECTORS } from '../../models/Connector';
import { ConnectorCallFailure } from '../../models/ConnectorCallFailure';
import { ConnectorNotFoundFailure } from '../../models/ConnectorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorRules } from '../../models/ConnectorRules';
import { InvalidConnectorFailure } from '../../models/InvalidConnectorFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorClients } from '../../ports/ConnectorClients';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PermissionDesk } from '../permission-desk/PermissionDesk';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

/** A connection's sign-in, kept apart from it and never shown: the token, key or password itself. */
export type ConnectorSecret = {
  readonly id: string;
  readonly value: string;
  /** Made anew each time a sign-in is kept, and no part of it: what was allowed as one account is asked again as another. */
  readonly marker?: string;
};

/** A connection as the office shows it: whether it holds a sign-in, never the sign-in. */
export type ConnectorWithSignIn = Connector & { readonly signedIn: boolean };

type Changed = Result<
  Connector,
  InvalidConnectorFailure | ConnectorNotFoundFailure | StorageFailure
>;

/** The most of a call's input a card shows. */
const MAX_CARD_INPUT = 2000;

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
@Injectable()
export class ConnectorsService {
  constructor(
    private readonly connectors: ConnectorsRepository,
    private readonly secrets: ConnectorSecretsRepository,
    private readonly clients: ConnectorClients,
    private readonly permissions: PermissionDesk,
    private readonly journal: TaskJournal,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly connectorRules: ConnectorRules,
  ) {}

  async list(): Promise<Result<readonly ConnectorWithSignIn[], StorageFailure>> {
    const [connectors, failure] = await this.connectors.list();
    if (failure) return Fail(failure);
    const [secrets, secretsFailure] = await this.secrets.list();
    if (secretsFailure) return Fail(secretsFailure);
    const signed = new Set(secrets.map((secret) => secret.id));
    return Ok(
      connectors.map((connector) => ({ ...connector, signedIn: signed.has(connector.id) })),
    );
  }

  /** Adds a connection with its sign-in, if it has one, and looks up what it can do. */
  async add(
    input: ConnectorInput,
    secret?: string,
  ): Promise<Result<Connector, InvalidConnectorFailure | StorageFailure>> {
    const [all, failure] = await this.connectors.list();
    if (failure) return Fail(failure);
    if (all.length >= MAX_CONNECTORS)
      return Fail(
        new InvalidConnectorFailure(`The office keeps at most ${MAX_CONNECTORS} connections.`),
      );
    const [connector, invalid] = this.connectorRules.createConnector({
      ...input,
      id: this.ids.newId('conn'),
      now: this.clock.now(),
    });
    if (invalid) return Fail(invalid);
    if (this.taken(all, connector))
      return Fail(
        new InvalidConnectorFailure(`A connection is already called "${connector.name}".`),
      );
    // The connection is stored before its sign-in, so a sign-in is never kept for a connection that is not.
    const [, storeFailure] = await this.connectors.save(connector);
    if (storeFailure) return Fail(storeFailure);
    if (secret?.trim()) {
      const [, secretFailure] = await this.secrets.save({
        id: connector.id,
        value: secret.trim(),
        marker: this.ids.newId('conn'),
      });
      if (secretFailure) {
        await this.connectors.remove(connector.id);
        return Fail(secretFailure);
      }
    }
    const [described, describeFailure] = await this.describe(connector);
    if (!describeFailure) return Ok(described);
    // A connection added halfway is not kept: its sign-in goes first, then the connection, so a retry is not refused.
    await this.secrets.remove(connector.id);
    await this.connectors.remove(connector.id);
    return Fail(describeFailure);
  }

  /**
   * Changes a connection. One sent somewhere else (another kind, address or way of signing in) must not take its kept
   * sign-in there: the change and forgetting it are one step. Nothing is forgotten when the change is refused, and the
   * old sign-in is put back when the changed connection cannot be stored.
   */
  async update(connectorId: string, changes: Partial<ConnectorInput>): Promise<Changed> {
    const [connector, failure] = await this.get(connectorId);
    if (failure) return Fail(failure);
    const [changed, invalid] = this.connectorRules.changeConnector(connector, changes);
    if (invalid) return Fail(invalid);
    const [all, listFailure] = await this.connectors.list();
    if (listFailure) return Fail(listFailure);
    if (this.taken(all, changed))
      return Fail(new InvalidConnectorFailure(`A connection is already called "${changed.name}".`));
    if (this.connectorRules.moves(connector, changed)) return this.moveSignedOut(changed);
    return changed.operations.length === 0 ? this.describe(changed) : this.store(changed);
  }

  private async moveSignedOut(changed: Connector): Promise<Changed> {
    const [kept, keptFailure] = await this.secrets.get(changed.id);
    if (keptFailure) return Fail(keptFailure);
    const [, forgetFailure] = await this.secrets.remove(changed.id);
    if (forgetFailure) return Fail(forgetFailure);
    const [moved, failure] = await this.describe(changed);
    if (!failure) return Ok(moved);
    if (kept) await this.secrets.save(kept);
    return Fail(failure);
  }

  /** Keeps a new sign-in, or forgets it, and looks again at what the connection can do with it. */
  async signIn(connectorId: string, secret: string | null): Promise<Changed> {
    const [connector, failure] = await this.get(connectorId);
    if (failure) return Fail(failure);
    const value = secret?.trim();
    const kept = value
      ? this.secrets.save({ id: connectorId, value, marker: this.ids.newId('conn') })
      : this.secrets.remove(connectorId);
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

  async remove(
    connectorId: string,
  ): Promise<Result<void, ConnectorNotFoundFailure | StorageFailure>> {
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
    return Ok(
      task
        ? all.filter((connector) => this.connectorRules.mayUse(connector, task.agentTypeId))
        : [],
    );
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
    if (!connector)
      return Fail(
        new ConnectorCallFailure(`There is no connection called "${name}" that you may use.`),
      );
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
    const refused = known.write
      ? await this.refusalOfWrite(taskId, connector, operation, input)
      : undefined;
    if (refused !== undefined) return Fail(new ConnectorCallFailure(refused));
    const [secret, secretFailure] = await this.secrets.get(connector.id);
    if (secretFailure) return Fail(secretFailure);
    const [answer, callFailure] = await this.clients.call(
      connector,
      { operation, input },
      secret?.value,
    );
    const [, saveFailure] = await this.store({ ...connector, lastUsedAt: this.clock.now() });
    if (saveFailure) return Fail(saveFailure);
    if (callFailure) return Fail(callFailure);
    return Ok(
      answer.length > MAX_ANSWER_CHARS
        ? `${answer.slice(0, MAX_ANSWER_CHARS)}\n[cut at ${MAX_ANSWER_CHARS} characters]`
        : answer,
    );
  }

  /** Why the user, or the office for them, did not allow an operation that changes something. */
  private async refusalOfWrite(
    taskId: string,
    connector: Connector,
    operation: string,
    input: Readonly<Record<string, unknown>>,
  ): Promise<string | undefined> {
    const title = `${connector.name}: ${operation}`;
    const written = JSON.stringify(input);
    const detailCut = written.length - MAX_CARD_INPUT;
    const [secret, failure] = await this.secrets.get(connector.id);
    if (failure) return `The office could not read the sign-in of "${connector.name}".`;
    const decision = await this.permissions.ask(
      taskId,
      {
        id: `connector-${this.ids.newId('conn')}`,
        title,
        toolKind: 'fetch',
        actionKind: 'outside',
        detail: written.slice(0, MAX_CARD_INPUT),
        ...(detailCut > 0 ? { detailCut, wholeDetail: written } : {}),
        options: ASK_OPTIONS,
      },
      // Where the write goes is part of what “Always” covers: the same name can be pointed somewhere else.
      {
        title,
        input: {
          connection: connector.name,
          connectionId: connector.id,
          kind: connector.kind,
          address: connector.address,
          signIn: connector.signIn,
          ...(secret?.marker ? { signInMarker: secret.marker } : {}),
          operation,
          arguments: input,
        },
      },
    );
    if (decision.outcome === 'selected' && decision.optionId === 'allow') return undefined;
    return decision.unasked ?? `The user did not allow "${operation}" on "${connector.name}".`;
  }

  private async describe(connector: Connector): Promise<Result<Connector, StorageFailure>> {
    const [secret, failure] = await this.secrets.get(connector.id);
    if (failure) return Fail(failure);
    const found = await this.clients.operations(connector, secret?.value);
    return this.store(this.connectorRules.described(connector, found));
  }

  private async get(
    connectorId: string,
  ): Promise<Result<Connector, ConnectorNotFoundFailure | StorageFailure>> {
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

  private taken(all: readonly Connector[], connector: Connector): boolean {
    return all.some(
      (each) =>
        each.id !== connector.id && each.name.toLowerCase() === connector.name.toLowerCase(),
    );
  }
}
