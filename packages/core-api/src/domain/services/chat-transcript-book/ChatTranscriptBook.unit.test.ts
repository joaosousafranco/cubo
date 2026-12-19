import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { ChatTranscriptBook } from './ChatTranscriptBook';

const models = new TestModels();

describe('ChatTranscriptBook', () => {
  describe('happy path', () => {
    it('numbers its entries as chat entries', async () => {
      // Arrange
      const store = new InMemoryTranscriptStore();
      const book = new ChatTranscriptBook(
        store,
        new RecordingEvents(),
        new FixedClock(),
        new SequentialIds(),
        models.transcript,
      );

      // Act
      const id = book.add('floor-1', 'chat-1', { kind: 'user', text: 'Hello' });

      // Assert
      const [entries] = await book.read('floor-1', 'chat-1');
      expect({ id, entries }).toEqual({
        id: 'chat-entry-1',
        entries: [{ kind: 'user', text: 'Hello', id: 'chat-entry-1', at: TEST_NOW }],
      });
    });
  });
});
