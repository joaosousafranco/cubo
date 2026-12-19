import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { FloorDataFiles, type FloorRecords } from './FloorDataFiles';

const removals: unknown[][] = [];

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    rm: (...args: Parameters<typeof actual.rm>) => {
      removals.push(args);
      return actual.rm(...args);
    },
  };
});

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'cubo-floor-data-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function filesOver(): FloorDataFiles {
  const config = { get: () => ({ CUBO_DATA_DIR: root }) };
  return new FloorDataFiles(
    new OfficeDataFolder(mock<ConstructorParameters<typeof OfficeDataFolder>[0]>(config)),
  );
}

async function floor(id: string, content = JSON.stringify({ id })): Promise<void> {
  await mkdir(join(root, 'floors', id), { recursive: true });
  await writeFile(join(root, 'floors', id, 'floor.json'), content);
}

describe('FloorDataFiles', () => {
  describe('happy path', () => {
    it('lists the floor folders', async () => {
      // Arrange
      await floor('a');
      await floor('b');
      const files = filesOver();

      // Act
      const ids = await files.floorIds();

      // Assert
      expect([...ids].sort()).toEqual(['a', 'b']);
    });

    it('lists none when there is no floors folder', async () => {
      // Arrange
      const files = filesOver();

      // Act
      const ids = await files.floorIds();

      // Assert
      expect(ids).toEqual([]);
    });

    it('ignores a folder without a floor.json', async () => {
      // Arrange
      await floor('a');
      await mkdir(join(root, 'floors', 'empty'), { recursive: true });
      await writeFile(join(root, 'floors', 'stray.txt'), 'x');
      const files = filesOver();

      // Act
      const ids = await files.floorIds();

      // Assert
      expect(ids).toEqual(['a']);
    });

    it('ignores a folder whose floor.json names another floor, as a copy under another name does', async () => {
      // Arrange
      await floor('a');
      await floor('a copy', JSON.stringify({ id: 'a' }));
      const files = filesOver();

      // Act
      const ids = await files.floorIds();

      // Assert
      expect(ids).toEqual(['a']);
    });

    it('ignores a folder whose floor.json does not parse or holds no floor', async () => {
      // Arrange
      await floor('a');
      await floor('broken', '{ not json');
      await floor('list', '[]');
      await floor('nothing', 'null');
      const files = filesOver();

      // Act
      const ids = await files.floorIds();

      // Assert
      expect(ids).toEqual(['a']);
    });

    it('removes the folder after every registered store forgot the floor', async () => {
      // Arrange
      await floor('a');
      const files = filesOver();
      const seen: string[] = [];
      const store: FloorRecords = {
        forgetFloor: async () => {
          seen.push(`forgot, folders: ${(await readdir(join(root, 'floors'))).join()}`);
        },
      };
      files.register(store);
      files.register(store);

      // Act
      const [, failure] = await files.remove('a');

      // Assert
      expect({ failure, seen, left: await readdir(join(root, 'floors')) }).toEqual({
        failure: undefined,
        seen: ['forgot, folders: a', 'forgot, folders: a'],
        left: [],
      });
    });

    it('remembers the floors it removed this run', async () => {
      // Arrange
      await floor('a');
      await floor('b');
      const files = filesOver();

      // Act
      await files.remove('a');

      // Assert
      expect({ a: files.wasRemoved('a'), b: files.wasRemoved('b') }).toEqual({ a: true, b: false });
    });

    it('tries a briefly held file again before the delete fails', async () => {
      // Arrange
      await floor('a');
      const files = filesOver();
      removals.length = 0;

      // Act
      await files.remove('a');

      // Assert
      expect(removals).toEqual([
        [
          join(root, 'floors', 'a'),
          { recursive: true, force: true, maxRetries: 3, retryDelay: 100 },
        ],
      ]);
    });

    it('removing a missing folder succeeds', async () => {
      // Arrange
      const files = filesOver();

      // Act
      const [, failure] = await files.remove('nope');

      // Assert
      expect(failure).toBeUndefined();
    });
  });

  describe('error handling', () => {
    it('answers a StorageFailure when a store cannot forget the floor, and keeps the folder', async () => {
      // Arrange
      await floor('a');
      const files = filesOver();
      files.register({ forgetFloor: () => Promise.reject(new Error('stuck')) });

      // Act
      const [, failure] = await files.remove('a');

      // Assert
      expect({
        failure: failure?.constructor.name,
        left: await readdir(join(root, 'floors')),
      }).toEqual({ failure: 'StorageFailure', left: ['a'] });
    });
    it('answers a StorageFailure when the folder cannot be removed', async () => {
      // Arrange
      await writeFile(join(root, 'floors'), 'not a folder');
      const files = filesOver();

      // Act
      const [, failure] = await files.remove('a');

      // Assert
      expect(failure?.constructor.name).toBe('StorageFailure');
    });
  });
});
