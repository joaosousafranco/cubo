import { Fail } from '@jsfsi-core/ts-crossplatform';

import { MemoryNameTurns } from '../../../test/TestSystem';
import { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { HireNamer } from './HireNamer';

describe('HireNamer', () => {
  it('names the next hire from the saved turn, skipping names in use on the floor', async () => {
    // Arrange
    const namer = new HireNamer(new MemoryNameTurns(2));

    // Act
    const name = await namer.pick(['Grace Hopper']);

    // Assert
    expect(name).toBe('Edsger Dijkstra');
  });

  it('starts from the top of the list when there is no turn or it cannot be read', async () => {
    // Arrange
    const unreadable = new MemoryNameTurns(9);
    unreadable.load = async () => Fail(new StorageFailure('disk'));

    // Act
    const names = [await new HireNamer(new MemoryNameTurns()).pick([]), await new HireNamer(unreadable).pick([])];

    // Assert
    expect(names).toEqual(['Ada Lovelace', 'Ada Lovelace']);
  });

  it('moves the turn past a saved hire on the list, and leaves it for a name not on it', async () => {
    // Arrange
    const turns = new MemoryNameTurns(0);
    const namer = new HireNamer(turns);

    // Act
    await namer.taken('Grace Hopper 2');
    const afterListed = turns.next;
    await namer.taken('Rita');

    // Assert
    expect({ afterListed, afterOther: turns.next }).toEqual({ afterListed: 3, afterOther: 3 });
  });
});
