import { aTask } from '../../../../test/builders';
import { testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { OfficeSessions } from './OfficeSessions';

describe('OfficeSessions', () => {
  describe('happy path', () => {
    it('owns the sessions of the office’s tasks and chats, leaving those without one', async () => {
      // Arrange
      const office = testOffice({
        tasks: [aTask({ sessionId: 'task-session' }), aTask({ id: 'task-2' })],
        chats: [
          {
            id: 'c1',
            floorId: 'floor-1',
            title: 'Ask',
            sessionId: 'chat-session',
            startedAt: TEST_NOW,
            updatedAt: TEST_NOW,
          },
          { id: 'c2', floorId: 'floor-1', title: 'New', startedAt: TEST_NOW, updatedAt: TEST_NOW },
        ],
      });
      await office.chats.load();
      await office.journal.load();
      const sessions = new OfficeSessions(office.journal, office.chats);

      // Act
      const owned = sessions.owned();

      // Assert
      expect([...owned]).toEqual(['task-session', 'chat-session']);
    });
  });
});
