import { MAX_EVENT_SOURCES } from '@cubo/contract/kernel/EventSources';
import {
  aConnector,
  anAutomation,
  eventOffice,
  SECRET,
  SOURCE_ID,
  UuidLikeIds,
} from '../../../../test/EventTesting';
import { TEST_NOW } from '../../../../test/TestSystem';
import { ConnectorNotFoundFailure } from '../../models/ConnectorNotFoundFailure';
import { EVENT_FLOOD_EVENTS } from '../../models/EventRateLimits';
import { EventSourceNotFoundFailure } from '../../models/EventSourceNotFoundFailure';
import { EventSourceNotPausedFailure } from '../../models/EventSourceNotPausedFailure';
import { InvalidEventSourceFailure } from '../../models/InvalidEventSourceFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { EventSourcesService } from './EventSourcesService';

async function office(tasks = [anAutomation()]) {
  const test = await eventOffice(tasks);
  const sources = new EventSourcesService(
    test.eventSourceRecords,
    test.eventSourceSecrets,
    test.connectorRecords,
    test.eventSecrets,
    test.eventHistory,
    test.eventRateLimits,
    test.repeats,
    new UuidLikeIds(),
    test.clock,
  );
  return { ...test, sources };
}

describe('EventSourcesService', () => {
  describe('create', () => {
    it('gives a source a random address and shows its secret once, keeping only a digest of it', async () => {
      // Arrange
      const test = await office();

      // Act
      const [made] = await test.sources.create('connector-1', '  Build bot  ');

      // Assert
      const kept = test.eventSourceSecrets.find(made!.source.id)!;
      expect({
        source: made!.source,
        secretStart: made!.secret.slice(0, 4),
        digest: kept.secretDigest === test.eventSecrets.digest(made!.secret),
        fileHoldsSecret: JSON.stringify(test.eventSourceSecrets.all()).includes(made!.secret),
        sourcesHoldSecret: JSON.stringify(test.eventSourceRecords.all()).includes(made!.secret),
      }).toEqual({
        source: {
          id: '00000000000040008000000000000001',
          connectorId: 'connector-1',
          name: 'Build bot',
          createdAt: TEST_NOW,
        },
        secretStart: 'evs_',
        digest: true,
        fileHoldsSecret: false,
        sourcesHoldSecret: false,
      });
    });

    it('gives two sources with the same name different addresses', async () => {
      // Arrange
      const test = await office();

      // Act
      const [first] = await test.sources.create('connector-1', 'Tracker');
      const [second] = await test.sources.create('connector-1', 'Tracker');

      // Assert
      expect(first!.source.id).not.toEqual(second!.source.id);
    });

    it('makes a secret that the intake accepts for the source', async () => {
      // Arrange
      const test = await office();
      const [made] = await test.sources.create('connector-1', 'Build bot');

      // Act
      const [source, failure] = await test.eventIntake.authenticate(made!.source.id, made!.secret);

      // Assert
      expect([source?.id, failure]).toEqual([made!.source.id, undefined]);
    });

    it('refuses a connection that is not there', async () => {
      // Arrange
      const test = await office();

      // Act
      const [, failure] = await test.sources.create('nope', 'Build bot');

      // Assert
      expect(failure).toEqual(new ConnectorNotFoundFailure('nope'));
    });

    it.each(['', '   ', 'x'.repeat(61)])('refuses the name %j', async (name) => {
      // Arrange
      const test = await office();

      // Act
      const [, failure] = await test.sources.create('connector-1', name);

      // Assert
      expect(failure).toEqual(
        new InvalidEventSourceFailure('Name the source in 1 to 60 characters.'),
      );
    });

    it('keeps at most 50 sources', async () => {
      // Arrange
      const test = await office();
      for (let index = 0; index < MAX_EVENT_SOURCES - 1; index += 1) {
        await test.eventSourceRecords.save({
          id: `source-${index}`,
          connectorId: 'connector-1',
          name: 'Other',
          createdAt: TEST_NOW,
        });
      }

      // Act
      const [, failure] = await test.sources.create('connector-1', 'One too many');

      // Assert
      expect(failure).toEqual(
        new InvalidEventSourceFailure('The office keeps at most 50 event sources.'),
      );
    });

    it('does not keep a source whose secret could not be kept', async () => {
      // Arrange
      const test = await office();
      test.eventSourceSecrets.failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.create('connector-1', 'Build bot');

      // Assert
      expect({ failure, sources: test.eventSourceRecords.all().map(({ id }) => id) }).toEqual({
        failure: new StorageFailure('disk'),
        sources: [SOURCE_ID],
      });
    });

    it.each([
      ['connectors', 'get'],
      ['sources', 'list'],
      ['sources', 'save'],
    ] as const)('says so when the %s cannot %s', async (which, operation) => {
      // Arrange
      const test = await office();
      const records = which === 'connectors' ? test.connectorRecords : test.eventSourceRecords;
      records.failOn(operation, new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.create('connector-1', 'Build bot');

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });
  });

  describe('list', () => {
    it('adds the time of the last event a source took', async () => {
      // Arrange
      const test = await office([]);
      await test.eventHistory.admit(SOURCE_ID, 'digest-1');
      await test.eventSourceRecords.save({
        id: 'other',
        connectorId: 'connector-1',
        name: 'Other',
        createdAt: TEST_NOW,
      });

      // Act
      const [sources] = await test.sources.list();

      // Assert
      expect(sources!.map(({ id, lastEventAt }) => [id, lastEventAt])).toEqual([
        [SOURCE_ID, TEST_NOW],
        ['other', undefined],
      ]);
    });

    it('adds the data field names of the last event for the field picker', async () => {
      // Arrange
      const test = await office([]);
      await test.eventHistory.admit(SOURCE_ID, 'digest-1', ['title', 'label']);

      // Act
      const [sources] = await test.sources.list();

      // Assert
      expect(sources!.find(({ id }) => id === SOURCE_ID)?.dataFields).toEqual(['title', 'label']);
    });

    it('adds what each source took today', async () => {
      // Arrange
      const test = await office([]);
      await test.eventHistory.note(SOURCE_ID, { outcome: 'round' });
      await test.eventHistory.note(SOURCE_ID, { outcome: 'refused', reason: 'shape' });

      // Act
      const [sources] = await test.sources.list();

      // Assert
      expect(sources!.find(({ id }) => id === SOURCE_ID)?.today).toEqual({
        accepted: 1,
        refused: 1,
      });
    });

    it('says so when the sources cannot be read', async () => {
      // Arrange
      const test = await office();
      test.eventSourceRecords.failOn('list', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.list();

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });
  });

  describe('recent', () => {
    it('gives the history of a source, the newest first', async () => {
      // Arrange
      const test = await office([]);
      await test.eventHistory.note(SOURCE_ID, { outcome: 'round', id: 'a' });
      await test.eventHistory.note(SOURCE_ID, { outcome: 'noMatch', id: 'b' });

      // Act
      const [lines] = await test.sources.recent(SOURCE_ID);

      // Assert
      expect(lines?.map(({ id }) => id)).toEqual(['b', 'a']);
    });

    it('says so when the source is not there, or its history cannot be read', async () => {
      // Arrange
      const test = await office([]);
      const failure = new StorageFailure('disk');

      // Act
      const [, missing] = await test.sources.recent('nope');
      test.eventLogRecords.failOn('get', failure);
      const [, unreadable] = await test.sources.recent(SOURCE_ID);

      // Assert
      expect([missing, unreadable]).toEqual([new EventSourceNotFoundFailure('nope'), failure]);
    });
  });

  describe('newSecret', () => {
    it('carries on after a change that threw', async () => {
      // Arrange
      const test = await office();
      const [first] = await test.sources.create('connector-1', 'Build bot');
      vi.spyOn(test.eventSourceSecrets, 'get').mockRejectedValueOnce(new Error('boom'));
      const broken = test.sources
        .newSecret(first!.source.id)
        .catch((error: Error) => error.message);

      // Act
      const [renewed] = await test.sources.newSecret(first!.source.id);

      // Assert
      expect([await broken, renewed?.source.id]).toEqual(['boom', first!.source.id]);
    });

    it('keeps both a new secret and a new signing key made at the same moment', async () => {
      // Arrange
      const test = await office();
      const [first] = await test.sources.create('connector-1', 'Build bot');

      // Act
      const [[renewed], [signed]] = await Promise.all([
        test.sources.newSecret(first!.source.id),
        test.sources.setSigning(first!.source.id, true),
      ]);

      // Assert
      const [stored] = await test.eventSourceSecrets.get(first!.source.id);
      expect([stored?.secretDigest, stored?.signingKey]).toEqual([
        test.eventSecrets.digest(renewed!.secret),
        signed!.signingKey,
      ]);
    });

    it('ends the old secret at once and shows the new one once', async () => {
      // Arrange
      const test = await office();
      const [first] = await test.sources.create('connector-1', 'Build bot');

      // Act
      const [renewed] = await test.sources.newSecret(first!.source.id);
      const afterwards = await Promise.all([
        test.eventIntake.authenticate(first!.source.id, first!.secret),
        test.eventIntake.authenticate(first!.source.id, renewed!.secret),
      ]);

      // Assert
      expect({
        differs: renewed!.secret !== first!.secret,
        old: afterwards[0][1]?.name,
        renewed: afterwards[1][0]?.id,
        fileHoldsSecret: JSON.stringify(test.eventSourceSecrets.all()).includes(renewed!.secret),
      }).toEqual({
        differs: true,
        old: 'EventUnauthorizedFailure',
        renewed: first!.source.id,
        fileHoldsSecret: false,
      });
    });

    it('refuses a source that is not there', async () => {
      // Arrange
      const test = await office();

      // Act
      const [, failure] = await test.sources.newSecret('nope');

      // Assert
      expect(failure).toEqual(new EventSourceNotFoundFailure('nope'));
    });

    it('says so when the new secret cannot be kept', async () => {
      // Arrange
      const test = await office();
      test.eventSourceSecrets.failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.newSecret(SOURCE_ID);

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('says so when the source cannot be read', async () => {
      // Arrange
      const test = await office();
      test.eventSourceRecords.failOn('get', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.newSecret(SOURCE_ID);

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });
  });

  describe('signing', () => {
    it('makes a source that signs with a signing key apart from its secret, shown once and kept for checking', async () => {
      // Arrange
      const test = await office();

      // Act
      const [made] = await test.sources.create('connector-1', 'Signed', true);

      // Assert
      const kept = test.eventSourceSecrets.find(made!.source.id)!;
      expect({
        signs: made!.source.signing,
        keyStart: made!.signingKey?.slice(0, 4),
        apart: made!.signingKey !== made!.secret,
        keptKey: kept.signingKey === made!.signingKey,
        digestOfSecret: kept.secretDigest === test.eventSecrets.digest(made!.secret),
        sourcesHoldKey: JSON.stringify(test.eventSourceRecords.all()).includes(made!.signingKey!),
      }).toEqual({
        signs: true,
        keyStart: 'evk_',
        apart: true,
        keptKey: true,
        digestOfSecret: true,
        sourcesHoldKey: false,
      });
    });

    it('makes a source that does not sign with no key', async () => {
      // Arrange
      const test = await office();

      // Act
      const [made] = await test.sources.create('connector-1', 'Plain');

      // Assert
      expect([
        made!.source.signing,
        made!.signingKey,
        test.eventSourceSecrets.find(made!.source.id)?.signingKey,
      ]).toEqual([undefined, undefined, undefined]);
    });

    it('switches signing on with a new key each time, the old one ending at once', async () => {
      // Arrange
      const test = await office();
      const [first] = await test.sources.setSigning(SOURCE_ID, true);

      // Act
      const [second] = await test.sources.setSigning(SOURCE_ID, true);

      // Assert
      expect({
        signs: second!.source.signing,
        changed: first!.signingKey !== second!.signingKey,
        kept: test.eventSourceSecrets.find(SOURCE_ID)?.signingKey === second!.signingKey,
        listed: test.eventSourceRecords.find(SOURCE_ID)?.signing,
      }).toEqual({ signs: true, changed: true, kept: true, listed: true });
    });

    it('switches signing off and forgets the key, keeping the secret', async () => {
      // Arrange
      const test = await office();
      await test.sources.setSigning(SOURCE_ID, true);

      // Act
      const [off] = await test.sources.setSigning(SOURCE_ID, false);

      // Assert
      expect({
        key: off!.signingKey,
        signs: test.eventSourceRecords.find(SOURCE_ID)?.signing,
        stored: test.eventSourceSecrets.find(SOURCE_ID),
      }).toEqual({
        key: undefined,
        signs: undefined,
        stored: { id: SOURCE_ID, secretDigest: test.eventSecrets.digest(SECRET) },
      });
    });

    it('keeps the signing key when the secret is renewed', async () => {
      // Arrange
      const test = await office();
      const [on] = await test.sources.setSigning(SOURCE_ID, true);

      // Act
      const [renewed] = await test.sources.newSecret(SOURCE_ID);

      // Assert
      expect(test.eventSourceSecrets.find(SOURCE_ID)).toEqual({
        id: SOURCE_ID,
        secretDigest: test.eventSecrets.digest(renewed!.secret),
        signingKey: on!.signingKey,
      });
    });

    it('lists a source that signs as one, never with its key', async () => {
      // Arrange
      const test = await office();
      const [on] = await test.sources.setSigning(SOURCE_ID, true);

      // Act
      const [listed] = await test.sources.list();

      // Assert
      expect([listed?.[0]?.signing, JSON.stringify(listed).includes(on!.signingKey!)]).toEqual([
        true,
        false,
      ]);
    });

    it('refuses a source that is not there', async () => {
      // Arrange
      const test = await office();

      // Act
      const [, failure] = await test.sources.setSigning('f'.repeat(32), true);

      // Assert
      expect(failure).toEqual(new EventSourceNotFoundFailure('f'.repeat(32)));
    });

    it('refuses a source with no secret record', async () => {
      // Arrange
      const test = await office();
      await test.eventSourceSecrets.remove(SOURCE_ID);

      // Act
      const [, failure] = await test.sources.setSigning(SOURCE_ID, true);

      // Assert
      expect(failure).toEqual(new EventSourceNotFoundFailure(SOURCE_ID));
    });

    it.each([
      ['the secrets cannot be read', 'eventSourceSecrets', 'get'],
      ['the key cannot be kept', 'eventSourceSecrets', 'save'],
      ['the source cannot be kept', 'eventSourceRecords', 'save'],
    ] as const)('says so when %s, switching on', async (_name, repository, operation) => {
      // Arrange
      const test = await office();
      test[repository].failOn(operation, new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.setSigning(SOURCE_ID, true);

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it.each([
      ['the source cannot be kept', 'eventSourceRecords'],
      ['the secrets cannot be kept', 'eventSourceSecrets'],
    ] as const)('says so when %s, switching off', async (_name, repository) => {
      // Arrange
      const test = await office();
      await test.sources.setSigning(SOURCE_ID, true);
      test[repository].failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.setSigning(SOURCE_ID, false);

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('never leaves a source that signs without a key when the key could not be kept', async () => {
      // Arrange
      const test = await office();
      test.eventSourceSecrets.failOn('save', new StorageFailure('disk'));

      // Act
      await test.sources.setSigning(SOURCE_ID, true);

      // Assert
      expect(test.eventSourceRecords.find(SOURCE_ID)?.signing).toBeUndefined();
    });

    it('says so when the secrets cannot be read for a new secret', async () => {
      // Arrange
      const test = await office();
      test.eventSourceSecrets.failOn('get', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.newSecret(SOURCE_ID);

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });
  });

  describe('resume', () => {
    it('lets a source paused for flooding take events again, and counts its flood from nothing', async () => {
      // Arrange
      const test = await office();
      for (let index = 0; index <= EVENT_FLOOD_EVENTS; index += 1)
        await test.eventIntake.take(test.eventSourceRecords.find(SOURCE_ID)!);
      const pausedAt = test.eventSourceRecords.find(SOURCE_ID)?.pausedAt;

      // Act
      const [resumed, failure] = await test.sources.resume(SOURCE_ID);
      const [, again] = await test.eventIntake.take(test.eventSourceRecords.find(SOURCE_ID)!);

      // Assert
      expect({
        pausedAt,
        failure,
        resumed: resumed?.pausedAt,
        kept: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt,
        again,
      }).toEqual({
        pausedAt: TEST_NOW,
        failure: undefined,
        resumed: undefined,
        kept: undefined,
        again: undefined,
      });
    });

    it('says so for a source that is not paused, and does nothing', async () => {
      // Arrange
      const test = await office();
      const before = test.eventSourceRecords.find(SOURCE_ID);
      test.eventSourceRecords.failOn('save', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.resume(SOURCE_ID);

      // Assert
      expect({ failure, kept: test.eventSourceRecords.find(SOURCE_ID) }).toEqual({
        failure: new EventSourceNotPausedFailure(SOURCE_ID),
        kept: before,
      });
    });

    it('says so for a source that is not there, and keeps the pause when it cannot be saved', async () => {
      // Arrange
      const test = await office();
      await test.eventSourceRecords.save({
        ...test.eventSourceRecords.find(SOURCE_ID)!,
        pausedAt: TEST_NOW,
      });

      // Act
      const [, missing] = await test.sources.resume('nope');
      test.eventSourceRecords.failOn('save', new StorageFailure('disk'));
      const [, unsaved] = await test.sources.resume(SOURCE_ID);

      // Assert
      expect({
        missing,
        unsaved,
        pausedAt: test.eventSourceRecords.find(SOURCE_ID)?.pausedAt,
      }).toEqual({
        missing: new EventSourceNotFoundFailure('nope'),
        unsaved: new StorageFailure('disk'),
        pausedAt: TEST_NOW,
      });
    });
  });

  describe('remove', () => {
    it('refuses its secret first, then removes the source and its log, and tells each automation that started on it', async () => {
      // Arrange
      const test = await office();
      await test.eventHistory.note(SOURCE_ID, { outcome: 'noMatch' });

      // Act
      const [, failure] = await test.sources.remove(SOURCE_ID);

      // Assert
      expect({
        failure,
        secrets: test.eventSourceSecrets.all(),
        sources: test.eventSourceRecords.all(),
        logs: test.eventLogRecords.all(),
        trigger: test.journal.get('task-1')?.repeat?.onEvent,
        notice: test.notices.list()[0],
      }).toEqual({
        failure: undefined,
        secrets: [],
        sources: [],
        logs: [],
        trigger: undefined,
        notice: expect.objectContaining({ kind: 'eventTriggerRemoved', sourceName: 'Tracker' }),
      });
    });

    it('keeps the source when its secret could not be removed, so nothing half-removed stays live', async () => {
      // Arrange
      const test = await office();
      test.eventSourceSecrets.failOn('remove', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.remove(SOURCE_ID);

      // Assert
      expect({ failure, sources: test.eventSourceRecords.all().length }).toEqual({
        failure: new StorageFailure('disk'),
        sources: 1,
      });
    });

    it('says so when the source cannot be removed', async () => {
      // Arrange
      const test = await office();
      test.eventSourceRecords.failOn('remove', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.remove(SOURCE_ID);

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('refuses a source that is not there', async () => {
      // Arrange
      const test = await office();

      // Act
      const [, failure] = await test.sources.remove('nope');

      // Assert
      expect(failure).toEqual(new EventSourceNotFoundFailure('nope'));
    });

    it('refuses its sender from this moment', async () => {
      // Arrange
      const test = await office();
      const [made] = await test.sources.create('connector-1', 'Build bot');

      // Act
      await test.sources.remove(made!.source.id);
      const [, failure] = await test.eventIntake.authenticate(made!.source.id, made!.secret);

      // Assert
      expect(failure?.name).toEqual('EventUnauthorizedFailure');
    });
  });

  describe('removeForConnector', () => {
    it('removes the sources on that connection and no others', async () => {
      // Arrange
      const test = await office();
      await test.eventSourceRecords.save({
        id: 'on-another',
        connectorId: 'connector-2',
        name: 'Other',
        createdAt: TEST_NOW,
      });

      // Act
      const [, failure] = await test.sources.removeForConnector('connector-1');

      // Assert
      expect({ failure, left: test.eventSourceRecords.all().map(({ id }) => id) }).toEqual({
        failure: undefined,
        left: ['on-another'],
      });
    });

    it('says so when a source cannot be removed', async () => {
      // Arrange
      const test = await office();
      test.eventSourceSecrets.failOn('remove', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.removeForConnector('connector-1');

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('says so when the sources cannot be read', async () => {
      // Arrange
      const test = await office();
      test.eventSourceRecords.failOn('list', new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.removeForConnector('connector-1');

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });
  });

  describe('prune', () => {
    it('removes the sources whose connection is gone, and keeps the rest', async () => {
      // Arrange
      const test = await office();
      await test.eventSourceRecords.save({
        id: 'orphan',
        connectorId: 'gone',
        name: 'Orphan',
        createdAt: TEST_NOW,
      });
      await test.connectorRecords.save(aConnector({ id: 'connector-1' }));

      // Act
      const [, failure] = await test.sources.prune();

      // Assert
      expect({ failure, left: test.eventSourceRecords.all().map(({ id }) => id) }).toEqual({
        failure: undefined,
        left: [SOURCE_ID],
      });
    });

    it.each([
      ['sources', 'list'],
      ['connectors', 'list'],
      ['secrets', 'remove'],
    ] as const)('says so when the %s cannot %s', async (which, operation) => {
      // Arrange
      const test = await office();
      await test.eventSourceRecords.save({
        id: 'orphan',
        connectorId: 'gone',
        name: 'Orphan',
        createdAt: TEST_NOW,
      });
      const records = {
        sources: test.eventSourceRecords,
        connectors: test.connectorRecords,
        secrets: test.eventSourceSecrets,
      }[which];
      records.failOn(operation, new StorageFailure('disk'));

      // Act
      const [, failure] = await test.sources.prune();

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });
  });

  describe('exists', () => {
    it('tells whether a source is there', async () => {
      // Arrange
      const test = await office();

      // Act
      const found = [await test.sources.exists(SOURCE_ID), await test.sources.exists('nope')];

      // Assert
      expect(found).toEqual([true, false]);
    });
  });
});
