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
import { ConnectorsController } from './connectors.controller';

describe('ConnectorsController', () => {
  let app: INestApplication;
  let connectors: ConnectorsService;

  beforeEach(async () => {
    connectors = mock<ConnectorsService>({
      add: vi.fn().mockResolvedValue(Ok({ id: 'connector-1' })),
      update: answering(),
      signIn: answering(),
      refresh: answering(),
      remove: answering(),
    });
    app = await communicationTestingApp({
      controllers: [ConnectorsController],
      providers: [{ provide: ConnectorsService, useValue: connectors }],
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
