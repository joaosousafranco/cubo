import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { PlaybookLibrary } from '../../../domain/services/playbook-library/PlaybookLibrary';
import { PlaybooksController } from './playbooks.controller';

describe('PlaybooksController', () => {
  let app: INestApplication;
  let playbooks: PlaybookLibrary;

  beforeEach(async () => {
    playbooks = mock<PlaybookLibrary>({
      add: vi.fn().mockResolvedValue(Ok({ id: 'playbook-1' })),
      update: answering(),
      remove: answering(),
    });
    app = await communicationTestingApp({
      controllers: [PlaybooksController],
      providers: [{ provide: PlaybookLibrary, useValue: playbooks }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      ['playbooks.add', { text: '---' }, () => playbooks.add, ['---'], { id: 'playbook-1' }],
      [
        'playbooks.update',
        { playbookId: 'p-1', text: '---' },
        () => playbooks.update,
        ['p-1', '---'],
        null,
      ],
      ['playbooks.remove', { playbookId: 'p-1' }, () => playbooks.remove, ['p-1']],
    ],
  );

  describe('#playbooks.add', () => {
    describe('error handling', () => {
      it('answers why the playbook could not be added', async () => {
        // Arrange
        vi.mocked(playbooks.add).mockResolvedValue(Fail(new StorageFailure('disk')));

        // Act
        const result = await runCommand(app, 'playbooks.add', { text: '---' });

        // Assert
        expect(result).toEqual({ ok: false, failure: { name: 'StorageFailure', message: 'disk' } });
      });
    });
  });
});
