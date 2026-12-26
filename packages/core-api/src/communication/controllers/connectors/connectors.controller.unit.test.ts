import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { ConnectorsService } from '../../../domain/services/connectors-service/ConnectorsService';
import { EventSourcesService } from '../../../domain/services/event-sources-service/EventSourcesService';
import { ConnectorsController } from './connectors.controller';

describe('ConnectorsController', () => {
  let app: INestApplication;
  let connectors: ConnectorsService;
  let eventSources: EventSourcesService;

  beforeEach(async () => {
    connectors = mock<ConnectorsService>({
      add: vi.fn().mockResolvedValue(Ok({ id: 'connector-1' })),
      update: answering(),
      signIn: answering(),
      refresh: answering(),
      remove: answering(),
    });
    eventSources = mock<EventSourcesService>({
      removeForConnector: vi.fn().mockResolvedValue(Ok(undefined)),
    });
    app = await communicationTestingApp({
      controllers: [ConnectorsController],
      providers: [
        { provide: ConnectorsService, useValue: connectors },
        { provide: EventSourcesService, useValue: eventSources },
      ],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  const connector = {
    name: 'Tracker',
    kind: 'mcpHttp',
    address: 'https://tracker.test/mcp',
    signIn: { kind: 'bearer' },
    writes: 'ask',
  };

  describePassThroughCommands(
    () => app,
    [
      [
        'connectors.add',
        { ...connector, secret: 's3cret' },
        () => connectors.add,
        [connector, 's3cret'],
        { id: 'connector-1' },
      ],
      [
        'connectors.update',
        { connectorId: 'c-1', name: 'Board' },
        () => connectors.update,
        ['c-1', { name: 'Board' }],
        null,
      ],
      [
        'connectors.update',
        { connectorId: 'c-1', agentTypeIds: ['tester'] },
        () => connectors.update,
        ['c-1', { agentTypeIds: ['tester'] }],
        null,
      ],
      [
        'connectors.update',
        { connectorId: 'c-1', agentTypeIds: null },
        () => connectors.update,
        ['c-1', { agentTypeIds: undefined }],
        null,
      ],
      [
        'connectors.signIn',
        { connectorId: 'c-1', secret: null },
        () => connectors.signIn,
        ['c-1', null],
        null,
      ],
      ['connectors.refresh', { connectorId: 'c-1' }, () => connectors.refresh, ['c-1'], null],
      ['connectors.remove', { connectorId: 'c-1' }, () => connectors.remove, ['c-1']],
    ],
  );

  describe('#connectors.remove', () => {
    describe('happy path', () => {
      it('removes the event sources on the connection with it', async () => {
        // Act
        await runCommand(app, 'connectors.remove', { connectorId: 'c-1' });

        // Assert
        expect(eventSources.removeForConnector).toHaveBeenCalledWith('c-1');
      });
    });

    describe('error handling', () => {
      it('leaves no live source when the connection could not be removed after them', async () => {
        // Arrange
        vi.mocked(connectors.remove).mockResolvedValue(Fail(new StorageFailure('disk')));

        // Act
        const result = await runCommand(app, 'connectors.remove', { connectorId: 'c-1' });

        // Assert
        expect({ result, sources: vi.mocked(eventSources.removeForConnector).mock.calls }).toEqual({
          result: { ok: false, failure: { name: 'StorageFailure', message: 'disk' } },
          sources: [['c-1']],
        });
      });

      it('keeps the connection, and says so, when its sources could not be removed', async () => {
        // Arrange
        vi.mocked(eventSources.removeForConnector).mockResolvedValue(
          Fail(new StorageFailure('disk')),
        );

        // Act
        const result = await runCommand(app, 'connectors.remove', { connectorId: 'c-1' });

        // Assert
        expect({ result, connection: vi.mocked(connectors.remove).mock.calls }).toEqual({
          result: { ok: false, failure: { name: 'StorageFailure', message: 'disk' } },
          connection: [],
        });
      });
    });
  });

  describe('#connectors.add', () => {
    describe('error handling', () => {
      it('answers why the connector could not be added', async () => {
        // Arrange
        vi.mocked(connectors.add).mockResolvedValue(Fail(new StorageFailure('disk')));

        // Act
        const result = await runCommand(app, 'connectors.add', connector);

        // Assert
        expect(result).toEqual({ ok: false, failure: { name: 'StorageFailure', message: 'disk' } });
      });
    });
  });
});
