import { type EventDayCounts, MAX_EVENT_SOURCES } from '@cubo/contract/kernel/EventSources';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ConnectorsRepository } from '../../../repositories/connectors-repository/ConnectorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSourceSecretsRepository } from '../../../repositories/event-source-secrets-repository/EventSourceSecretsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSourcesRepository } from '../../../repositories/event-sources-repository/EventSourcesRepository';
import { ConnectorNotFoundFailure } from '../../models/ConnectorNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventRateLimits } from '../../models/EventRateLimits';
import type { EventHistoryLine, EventSource } from '../../models/EventSource';
import { EventSourceNotFoundFailure } from '../../models/EventSourceNotFoundFailure';
import { EventSourceNotPausedFailure } from '../../models/EventSourceNotPausedFailure';
import { InvalidEventSourceFailure } from '../../models/InvalidEventSourceFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventSecrets } from '../../ports/EventSecrets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { EventHistory } from '../event-history/EventHistory';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRepeats } from '../task-repeats/TaskRepeats';

const NAME_MAX = 60;

/** A source as the office shows it, with the last time it heard from a sender. */
export type EventSourceListing = EventSource & {
  readonly today: EventDayCounts;
  readonly lastEventAt?: string;
  readonly dataFields?: readonly string[];
};

/** A source just made or given a new secret: the secret is shown this once and kept nowhere. */
export type SourceWithSecret = { readonly source: EventSource; readonly secret: string };

/** A source whose signing was just switched on: the key is shown this once and kept for signatures to be checked with. */
export type SourceWithSigningKey = {
  readonly source: EventSource;
  readonly signingKey?: string;
};

type Failed = EventSourceNotFoundFailure | StorageFailure;
type ResumeFailed = Failed | EventSourceNotPausedFailure;

/**
 * The event sources: addresses on this computer where programs the user runs may post events. Only the user makes, renews and
 * removes them, from the console; a source's secret is shown once and only its digest is kept.
 */
@Injectable()
export class EventSourcesService {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly sources: EventSourcesRepository,
    private readonly secrets: EventSourceSecretsRepository,
    private readonly connectors: ConnectorsRepository,
    private readonly eventSecrets: EventSecrets,
    private readonly history: EventHistory,
    private readonly limits: EventRateLimits,
    private readonly repeats: TaskRepeats,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async list(): Promise<Result<readonly EventSourceListing[], StorageFailure>> {
    const [sources, failure] = await this.sources.list();
    if (failure) return Fail(failure);
    return Ok(
      await Promise.all(
        sources.map(async (source) => {
          const lastEventAt = await this.history.lastEventAt(source.id);
          const dataFields = await this.history.dataFields(source.id);
          const today = await this.history.today(source.id);
          return {
            ...source,
            today,
            ...(lastEventAt ? { lastEventAt } : {}),
            ...(dataFields ? { dataFields } : {}),
          };
        }),
      ),
    );
  }

  /** Makes a source on a connection; its secret is returned once. Two sources may share a name: each has a random id. */
  async create(
    connectorId: string,
    name: string,
    signing = false,
  ): Promise<
    Result<
      SourceWithSecret & { readonly signingKey?: string },
      ConnectorNotFoundFailure | InvalidEventSourceFailure | StorageFailure
    >
  > {
    const [connector, connectorFailure] = await this.connectors.get(connectorId);
    if (connectorFailure) return Fail(connectorFailure);
    if (!connector) return Fail(new ConnectorNotFoundFailure(connectorId));
    const label = name.trim();
    if (!label || label.length > NAME_MAX)
      return Fail(new InvalidEventSourceFailure(`Name the source in 1 to ${NAME_MAX} characters.`));
    const [all, listFailure] = await this.sources.list();
    if (listFailure) return Fail(listFailure);
    if (all.length >= MAX_EVENT_SOURCES)
      return Fail(
        new InvalidEventSourceFailure(
          `The office keeps at most ${MAX_EVENT_SOURCES} event sources.`,
        ),
      );
    const source: EventSource = {
      // At least 96 bits, from the id generator, never derived from the name: nobody can guess the address.
      id: this.ids.newId('event-source').replaceAll('-', ''),
      connectorId,
      name: label,
      createdAt: this.clock.now(),
      ...(signing ? { signing } : {}),
    };
    const secret = this.eventSecrets.newSecret();
    const signingKey = signing ? this.eventSecrets.newSigningKey() : undefined;
    // The source is kept before its secret and goes again if the secret cannot be kept.
    const [, saveFailure] = await this.sources.save(source);
    if (saveFailure) return Fail(saveFailure);
    const [, secretFailure] = await this.secrets.save({
      id: source.id,
      secretDigest: this.eventSecrets.digest(secret),
      ...(signingKey ? { signingKey } : {}),
    });
    if (secretFailure) {
      await this.sources.remove(source.id);
      return Fail(secretFailure);
    }
    return Ok({ source, secret, ...(signingKey ? { signingKey } : {}) });
  }

  /** A new secret for a source: the old one ends at once. */
  newSecret(sourceId: string): Promise<Result<SourceWithSecret, Failed>> {
    return this.serially(() => this.newSecretNow(sourceId));
  }

  private async newSecretNow(sourceId: string): Promise<Result<SourceWithSecret, Failed>> {
    const [source, failure] = await this.get(sourceId);
    if (failure) return Fail(failure);
    const [stored, storedFailure] = await this.secrets.get(sourceId);
    if (storedFailure) return Fail(storedFailure);
    const secret = this.eventSecrets.newSecret();
    // The signing key is a value of its own: a new secret leaves it as it is.
    const [, secretFailure] = await this.secrets.save({
      ...stored,
      id: sourceId,
      secretDigest: this.eventSecrets.digest(secret),
    });
    return secretFailure ? Fail(secretFailure) : Ok({ source, secret });
  }

  /**
   * Switches signing on or off. On, a new signing key is made each time (the old one ends at once) and returned this once; off,
   * the key is forgotten. The key is kept before the source says it signs, and forgotten after it stops saying so, so a source
   * never signs without a key.
   */
  setSigning(sourceId: string, signing: boolean): Promise<Result<SourceWithSigningKey, Failed>> {
    return this.serially(() => this.setSigningNow(sourceId, signing));
  }

  private async setSigningNow(
    sourceId: string,
    signing: boolean,
  ): Promise<Result<SourceWithSigningKey, Failed>> {
    const [source, failure] = await this.get(sourceId);
    if (failure) return Fail(failure);
    const [stored, storedFailure] = await this.secrets.get(sourceId);
    if (storedFailure) return Fail(storedFailure);
    if (!stored) return Fail(new EventSourceNotFoundFailure(sourceId));
    const { signingKey: _old, ...withoutKey } = stored;
    const { signing: _was, ...plain } = source;
    if (!signing) {
      const [, sourceFailure] = await this.sources.save(plain);
      if (sourceFailure) return Fail(sourceFailure);
      const [, keyFailure] = await this.secrets.save(withoutKey);
      return keyFailure ? Fail(keyFailure) : Ok({ source: plain });
    }
    const signingKey = this.eventSecrets.newSigningKey();
    const [, keyFailure] = await this.secrets.save({ ...withoutKey, signingKey });
    if (keyFailure) return Fail(keyFailure);
    const signs = { ...plain, signing: true };
    const [, sourceFailure] = await this.sources.save(signs);
    return sourceFailure ? Fail(sourceFailure) : Ok({ source: signs, signingKey });
  }

  /** A source paused for flooding takes events again, and its flood is counted from nothing. */
  resume(sourceId: string): Promise<Result<EventSource, ResumeFailed>> {
    return this.serially(() => this.resumeNow(sourceId));
  }

  private async resumeNow(sourceId: string): Promise<Result<EventSource, ResumeFailed>> {
    const [source, failure] = await this.get(sourceId);
    if (failure) return Fail(failure);
    if (!source.pausedAt) return Fail(new EventSourceNotPausedFailure(sourceId));
    const { pausedAt: _paused, ...running } = source;
    const [, saveFailure] = await this.sources.save(running);
    if (saveFailure) return Fail(saveFailure);
    this.limits.forget(sourceId);
    return Ok(running);
  }

  /**
   * Removes a source: its secret goes first, so a sender holding it is refused from this moment; then the source, its log and
   * what the office counted for it. Each automation that started on its events keeps its schedule and says so.
   */
  remove(sourceId: string): Promise<Result<void, Failed>> {
    return this.serially(() => this.removeNow(sourceId));
  }

  private async removeNow(sourceId: string): Promise<Result<void, Failed>> {
    const [source, failure] = await this.get(sourceId);
    if (failure) return Fail(failure);
    const [, secretFailure] = await this.secrets.remove(sourceId);
    if (secretFailure) return Fail(secretFailure);
    const [, sourceFailure] = await this.sources.remove(sourceId);
    if (sourceFailure) return Fail(sourceFailure);
    this.limits.forget(sourceId);
    await this.history.forget(sourceId);
    this.repeats.removeEventTrigger(sourceId, source.name);
    return Ok(undefined);
  }

  /** A connection is gone: so are the sources on it. */
  async removeForConnector(connectorId: string): Promise<Result<void, Failed>> {
    const [sources, failure] = await this.sources.list();
    if (failure) return Fail(failure);
    for (const source of sources.filter((candidate) => candidate.connectorId === connectorId)) {
      const [, removeFailure] = await this.remove(source.id);
      if (removeFailure) return Fail(removeFailure);
    }
    return Ok(undefined);
  }

  /** At start: sources whose connection is gone are removed. */
  async prune(): Promise<Result<void, Failed>> {
    const [sources, failure] = await this.sources.list();
    if (failure) return Fail(failure);
    const [connectors, connectorsFailure] = await this.connectors.list();
    if (connectorsFailure) return Fail(connectorsFailure);
    const known = new Set(connectors.map((connector) => connector.id));
    for (const connectorId of new Set(sources.map((source) => source.connectorId))) {
      if (known.has(connectorId)) continue;
      const [, removeFailure] = await this.removeForConnector(connectorId);
      if (removeFailure) return Fail(removeFailure);
    }
    return Ok(undefined);
  }

  /** The source's last 100 history lines, the newest first: metadata only. */
  async recent(sourceId: string): Promise<Result<readonly EventHistoryLine[], Failed>> {
    const [, failure] = await this.get(sourceId);
    return failure ? Fail(failure) : this.history.lines(sourceId);
  }

  /** Whether the source exists, for an automation that would start on its events. */
  async exists(sourceId: string): Promise<boolean> {
    const [source] = await this.sources.get(sourceId);
    return source !== undefined;
  }

  async get(sourceId: string): Promise<Result<EventSource, Failed>> {
    const [source, failure] = await this.sources.get(sourceId);
    if (failure) return Fail(failure);
    return source ? Ok(source) : Fail(new EventSourceNotFoundFailure(sourceId));
  }

  /** Changes to a source and its secrets run one at a time: two read-then-write changes at once would lose one. */
  private serially<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(work, work);
    this.tail = next.catch(() => undefined);
    return next;
  }
}
