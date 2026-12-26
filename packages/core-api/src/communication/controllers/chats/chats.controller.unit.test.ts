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
  let build: (fromConsole: boolean) => Promise<INestApplication>;
  let chats: FloorChats;

  beforeEach(async () => {
    chats = mock<FloorChats>({
      markNotFromConsole: vi.fn(),
      start: vi.fn().mockResolvedValue(Ok({ id: 'chat-1' })),
      send: answering(),
      stop: answering(),
      delete: answering(),
    });
    build = (fromConsole) =>
      communicationTestingApp({
        fromConsole,
        controllers: [ChatsController],
        providers: [{ provide: FloorChats, useValue: chats }],
      });
    app = await build(true);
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
  describe('a message that does not come from the console', () => {
    it('marks the conversation when chats.start does not come from a paired console', async () => {
      // Arrange
      await app.close();
      app = await build(false);

      // Act
      await runCommand(app, 'chats.start', { floorId: 'floor-1', text: 'Hi' });

      // Assert
      expect({
        marked: vi.mocked(chats.markNotFromConsole).mock.calls,
        started: vi.mocked(chats.start).mock.calls.length,
      }).toEqual({ marked: [['chat-1']], started: 1 });
    });

    it('leaves the conversation unmarked when chats.start comes from a paired console', async () => {
      // Act
      await runCommand(app, 'chats.start', { floorId: 'floor-1', text: 'Hi' });

      // Assert
      expect(vi.mocked(chats.markNotFromConsole).mock.calls).toEqual([]);
    });

    it('marks the conversation when chats.send does not come from a paired console, before the message', async () => {
      // Arrange
      await app.close();
      app = await build(false);

      // Act
      await runCommand(app, 'chats.send', { chatId: 'chat-1', text: 'And?' });

      // Assert
      expect({
        marked: vi.mocked(chats.markNotFromConsole).mock.calls,
        sent: vi.mocked(chats.send).mock.calls.length,
      }).toEqual({ marked: [['chat-1']], sent: 1 });
    });

    it('leaves the conversation unmarked when chats.send comes from a paired console', async () => {
      // Act
      await runCommand(app, 'chats.send', { chatId: 'chat-1', text: 'And?' });

      // Assert
      expect(vi.mocked(chats.markNotFromConsole).mock.calls).toEqual([]);
    });
  });
});
