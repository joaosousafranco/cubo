import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { WorkshopTranscriptBook } from './WorkshopTranscriptBook';

const models = new TestModels();

describe('WorkshopTranscriptBook', () => {
  describe('happy path', () => {
    it('numbers its entries as workshop entries', async () => {
      // Arrange
      const store = new InMemoryTranscriptStore();
      const book = new WorkshopTranscriptBook(
        store,
        new RecordingEvents(),
        new FixedClock(),
        new SequentialIds(),
        models.transcript,
      );

      // Act
      const id = book.add('workshops', 'workshop-1', { kind: 'user', text: 'Hello' });

      // Assert
      const [entries] = await book.read('workshops', 'workshop-1');
      expect({ id, entries }).toEqual({
        id: 'workshop-entry-1',
        entries: [{ kind: 'user', text: 'Hello', id: 'workshop-entry-1', at: TEST_NOW }],
      });
    });
  });
});
