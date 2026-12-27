import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';
import { communicationTestingApp, runCommand } from '../../../../test/CommunicationTesting';
import { EventSourceNotFoundFailure } from '../../../domain/models/EventSourceNotFoundFailure';
import { InvalidEventSourceFailure } from '../../../domain/models/InvalidEventSourceFailure';
import { EventIntake } from '../../../domain/services/event-intake/EventIntake';
import { EventSourcesService } from '../../../domain/services/event-sources-service/EventSourcesService';
import { EventSourcesController } from './event-sources.controller';

const SOURCE = {
  id: 'source-1',
  connectorId: 'c-1',
  name: 'Tracker',
  createdAt: '2026-12-11T10:00:00.000Z',
};

describe('EventSourcesController', () => {
  let app: INestApplication;
  let sources: EventSourcesService;
  let intake: EventIntake;

  beforeEach(async () => {
    sources = mock<EventSourcesService>({
      create: vi.fn().mockResolvedValue(Ok({ source: SOURCE, secret: 'evs_new' })),
      newSecret: vi.fn().mockResolvedValue(Ok({ source: SOURCE, secret: 'evs_renewed' })),
      remove: vi.fn().mockResolvedValue(Ok(undefined)),
      resume: vi.fn(),
      setSigning: vi.fn(),
      get: vi.fn().mockResolvedValue(Ok(SOURCE)),
      recent: vi.fn(),
    });
    intake = mock<EventIntake>({ sendTest: vi.fn().mockResolvedValue(Ok(undefined)) });
    app = await communicationTestingApp({
      controllers: [EventSourcesController],
      providers: [
        { provide: EventSourcesService, useValue: sources },
        { provide: EventIntake, useValue: intake },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describe('happy path', () => {
    it('makes a source and answers with its id and its secret, once', async () => {
      // Act
      const result = await runCommand(app, 'eventSources.create', {
        connectorId: 'c-1',
        name: 'Tracker',
      });

      // Assert
      expect({ result, calls: vi.mocked(sources.create).mock.calls }).toEqual({
        result: { ok: true, value: { id: 'source-1', secret: 'evs_new' } },
        calls: [['c-1', 'Tracker', false]],
      });
    });

    it('makes a source that signs and answers with its signing key as well, once', async () => {
      // Arrange
      vi.mocked(sources.create).mockResolvedValue(
        Ok({ source: SOURCE, secret: 'evs_new', signingKey: 'evk_new' }),
      );

      // Act
      const result = await runCommand(app, 'eventSources.create', {
        connectorId: 'c-1',
        name: 'Tracker',
        signing: true,
      });

      // Assert
      expect({ result, calls: vi.mocked(sources.create).mock.calls }).toEqual({
        result: { ok: true, value: { id: 'source-1', secret: 'evs_new', signingKey: 'evk_new' } },
        calls: [['c-1', 'Tracker', true]],
      });
    });

    it('switches signing on and answers with the new signing key, once', async () => {
      // Arrange
      vi.mocked(sources.setSigning).mockResolvedValue(
        Ok({ source: SOURCE, signingKey: 'evk_new' }),
      );

      // Act
      const result = await runCommand(app, 'eventSources.setSigning', {
        sourceId: 'source-1',
        signing: true,
      });

      // Assert
      expect({ result, calls: vi.mocked(sources.setSigning).mock.calls }).toEqual({
        result: { ok: true, value: { id: 'source-1', signingKey: 'evk_new' } },
        calls: [['source-1', true]],
      });
    });

    it('switches signing off and answers with no key', async () => {
      // Arrange
      vi.mocked(sources.setSigning).mockResolvedValue(Ok({ source: SOURCE }));

      // Act
      const result = await runCommand(app, 'eventSources.setSigning', {
        sourceId: 'source-1',
        signing: false,
      });

      // Assert
      expect(result).toEqual({ ok: true, value: { id: 'source-1' } });
    });

    it('gives a source a new secret', async () => {
      // Act
      const result = await runCommand(app, 'eventSources.newSecret', { sourceId: 'source-1' });

      // Assert
      expect(result).toEqual({ ok: true, value: { id: 'source-1', secret: 'evs_renewed' } });
    });

    it('removes a source', async () => {
      // Act
      const result = await runCommand(app, 'eventSources.remove', { sourceId: 'source-1' });

      // Assert
      expect({ result, calls: vi.mocked(sources.remove).mock.calls }).toEqual({
        result: { ok: true, value: null },
        calls: [['source-1']],
      });
    });

    it('resumes a source that paused itself for flooding', async () => {
      // Arrange
      vi.mocked(sources.resume).mockResolvedValue(Ok(SOURCE));

      // Act
      const result = await runCommand(app, 'eventSources.resume', { sourceId: 'source-1' });

      // Assert
      expect({ result, calls: vi.mocked(sources.resume).mock.calls }).toEqual({
        result: { ok: true, value: null },
        calls: [['source-1']],
      });
    });

    it('gives the history of a source', async () => {
      // Arrange
      const line = {
        at: '2026-12-11T10:00:00.000Z',
        outcome: 'round',
        type: 'a',
        id: '1',
      } as const;
      vi.mocked(sources.recent).mockResolvedValue(Ok([line]));

      // Act
      const result = await runCommand(app, 'eventSources.history', { sourceId: 'source-1' });

      // Assert
      expect({ result, calls: vi.mocked(sources.recent).mock.calls }).toEqual({
        result: { ok: true, value: { lines: [line] } },
        calls: [['source-1']],
      });
    });

    it('sends a test event through the intake', async () => {
      // Act
      const result = await runCommand(app, 'eventSources.test', { sourceId: 'source-1' });

      // Assert
      expect({ result, calls: vi.mocked(intake.sendTest).mock.calls }).toEqual({
        result: { ok: true, value: null },
        calls: [[SOURCE]],
      });
    });
  });

  describe('error handling', () => {
    it('answers why a history could not be given', async () => {
      // Arrange
      vi.mocked(sources.recent).mockResolvedValue(Fail(new EventSourceNotFoundFailure('nope')));

      // Act
      const result = await runCommand(app, 'eventSources.history', { sourceId: 'nope' });

      // Assert
      expect(result).toMatchObject({ ok: false, failure: { name: 'EventSourceNotFoundFailure' } });
    });

    it('answers why a source could not be made', async () => {
      // Arrange
      vi.mocked(sources.create).mockResolvedValue(Fail(new InvalidEventSourceFailure('Name it.')));

      // Act
      const result = await runCommand(app, 'eventSources.create', {
        connectorId: 'c-1',
        name: 'x',
      });

      // Assert
      expect(result).toEqual({
        ok: false,
        failure: { name: 'InvalidEventSourceFailure', message: 'Name it.' },
      });
    });

    it('answers why signing could not be changed', async () => {
      // Arrange
      vi.mocked(sources.setSigning).mockResolvedValue(Fail(new EventSourceNotFoundFailure('nope')));

      // Act
      const result = await runCommand(app, 'eventSources.setSigning', {
        sourceId: 'nope',
        signing: true,
      });

      // Assert
      expect(result).toMatchObject({ ok: false, failure: { name: 'EventSourceNotFoundFailure' } });
    });

    it('answers why a source could not be resumed', async () => {
      // Arrange
      vi.mocked(sources.resume).mockResolvedValue(Fail(new EventSourceNotFoundFailure('nope')));

      // Act
      const result = await runCommand(app, 'eventSources.resume', { sourceId: 'nope' });

      // Assert
      expect(result).toMatchObject({ ok: false, failure: { name: 'EventSourceNotFoundFailure' } });
    });

    it('answers why a new secret could not be made', async () => {
      // Arrange
      vi.mocked(sources.newSecret).mockResolvedValue(Fail(new EventSourceNotFoundFailure('nope')));

      // Act
      const result = await runCommand(app, 'eventSources.newSecret', { sourceId: 'nope' });

      // Assert
      expect(result).toEqual({
        ok: false,
        failure: expect.objectContaining({ name: 'EventSourceNotFoundFailure' }),
      });
    });

    it('answers why a test event could not be sent', async () => {
      // Arrange
      vi.mocked(sources.get).mockResolvedValue(Fail(new EventSourceNotFoundFailure('nope')));

      // Act
      const result = await runCommand(app, 'eventSources.test', { sourceId: 'nope' });

      // Assert
      expect(result).toEqual({
        ok: false,
        failure: expect.objectContaining({ name: 'EventSourceNotFoundFailure' }),
      });
    });
  });
});
