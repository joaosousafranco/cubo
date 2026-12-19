import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { TranscriptBook } from './TranscriptBook';

const models = new TestModels();

describe('TranscriptBook', () => {
  it('writes a compaction as an entry of its own', async () => {
    // Arrange
    const book = new TranscriptBook(
      new InMemoryTranscriptStore(),
      new RecordingEvents(),
      new FixedClock(),
      new SequentialIds(),
      models.transcript,
    );

    // Act
    book.record('floor-1', 'task-1', {
      type: 'compaction',
      record: { at: TEST_NOW, reason: 'mid-turn', before: 352_000, after: 41_000 },
    });

    // Assert
    const [entries] = await book.read('floor-1', 'task-1');
    expect(entries).toEqual([
      {
        kind: 'compaction',
        id: 'entry-1',
        at: TEST_NOW,
        reason: 'mid-turn',
        before: 352_000,
        after: 41_000,
      },
    ]);
  });

  it('writes a failed compaction without an after', async () => {
    // Arrange
    const book = new TranscriptBook(
      new InMemoryTranscriptStore(),
      new RecordingEvents(),
      new FixedClock(),
      new SequentialIds(),
      models.transcript,
    );

    // Act
    book.record('floor-1', 'task-1', {
      type: 'compaction',
      record: { at: TEST_NOW, reason: 'between-turns', before: 160_000, failed: true },
    });

    // Assert
    const [entries] = await book.read('floor-1', 'task-1');
    expect(entries).toEqual([
      {
        kind: 'compaction',
        id: 'entry-1',
        at: TEST_NOW,
        reason: 'between-turns',
        before: 160_000,
        failed: true,
      },
    ]);
  });
});
