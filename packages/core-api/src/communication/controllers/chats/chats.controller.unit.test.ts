import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { INestApplication } from '@nestjs/common';

import {
  answering,
  communicationTestingApp,
  describePassThroughCommands,
  runCommand,
} from '../../../../test/CommunicationTesting';
import { FloorNotFoundFailure } from '../../../domain/models/FloorNotFoundFailure';
import { FloorChats } from '../../../domain/services/floor-chats/FloorChats';
import { ChatsController } from './chats.controller';

describe('ChatsController', () => {
  let app: INestApplication;
  let chats: FloorChats;

  beforeEach(async () => {
    chats = mock<FloorChats>({
      start: vi.fn().mockResolvedValue(Ok({ id: 'chat-1' })),
      send: answering(),
      stop: answering(),
      delete: answering(),
    });
    app = await communicationTestingApp({
      controllers: [ChatsController],
      providers: [{ provide: FloorChats, useValue: chats }],
    });
  });

  afterEach(async () => {
    await app.close();
  });

  describePassThroughCommands(
    () => app,
    [
      [
        'chats.start',
        { floorId: 'floor-1', text: 'Hi', staffId: 'staff-1' },
        () => chats.start,
        ['floor-1', 'Hi', 'staff-1'],
        { id: 'chat-1' },
      ],
      ['chats.send', { chatId: 'chat-1', text: 'And?' }, () => chats.send, ['chat-1', 'And?']],
      ['chats.stop', { chatId: 'chat-1' }, () => chats.stop, ['chat-1']],
      ['chats.delete', { chatId: 'chat-1' }, () => chats.delete, ['chat-1']],
    ],
  );

  describe('#chats.start', () => {
    describe('error handling', () => {
      it('answers why the chat could not start', async () => {
        // Arrange
        vi.mocked(chats.start).mockResolvedValue(Fail(new FloorNotFoundFailure('nope')));

        // Act
        const result = await runCommand(app, 'chats.start', { floorId: 'nope', text: 'Hi' });

        // Assert
        expect(result).toEqual({
          ok: false,
          failure: { name: 'FloorNotFoundFailure', floorId: 'nope' },
        });
      });
    });
  });
});
