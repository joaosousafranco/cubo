import { InMemoryTranscripts } from './InMemoryTranscripts';

describe('InMemoryTranscripts', () => {
  it('keeps, loads and removes a transcript, and loads nothing for one it does not have', async () => {
    // Arrange
    const store = new InMemoryTranscripts();
    const entry = { id: 'e-1', kind: 'user', text: 'Hi', at: '2026-12-12T10:00:00.000Z' } as const;

    // Act
    await store.save('floor-1', 'w-1', [entry]);
    const [kept] = await store.load('floor-1', 'w-1');
    await store.remove('floor-1', 'w-1');
    const [gone] = await store.load('floor-1', 'w-1');

    // Assert
    expect({ kept, gone }).toEqual({ kept: [entry], gone: [] });
  });
});
