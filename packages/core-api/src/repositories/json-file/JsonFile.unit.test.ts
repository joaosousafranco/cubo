import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { JsonFile } from './JsonFile';

let root: string;

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'cubo-json-file-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('JsonFile', () => {
  describe('happy path', () => {
    it('settled resolves after the pending write', async () => {
      // Arrange
      const path = join(root, 'a.json');
      const file = new JsonFile(path);
      void file.write([1]);

      // Act
      await file.settled();

      // Assert
      expect(JSON.parse(await readFile(path, 'utf8'))).toEqual([1]);
    });

    it('settled resolves at once when nothing is being written', async () => {
      // Arrange
      const file = new JsonFile(join(root, 'a.json'));

      // Act
      const settled = file.settled();

      // Assert
      await expect(settled).resolves.toBeUndefined();
    });

    it('removes the file after the write in flight, so that write does not bring it back', async () => {
      // Arrange
      const path = join(root, 'a.json');
      const file = new JsonFile(path);
      const writing = file.write([1]);

      // Act
      const [, failure] = await file.remove();
      await writing;

      // Assert
      expect({ failure, left: await exists(path) }).toEqual({ failure: undefined, left: false });
    });

    it('writes a value that came while a remove waited, after the remove', async () => {
      // Arrange
      const path = join(root, 'a.json');
      const file = new JsonFile(path);
      const writing = file.write([1]);
      const removing = file.remove();

      // Act
      const [, failure] = await file.write([2]);
      await Promise.all([writing, removing]);

      // Assert
      expect({ failure, content: JSON.parse(await readFile(path, 'utf8')) }).toEqual({
        failure: undefined,
        content: [2],
      });
    });
  });

  describe('error handling', () => {
    it('answers a StorageFailure when the file cannot be removed', async () => {
      // Arrange
      const file = new JsonFile(join(root, 'not-a-folder', 'a.json'));
      await writeFile(join(root, 'not-a-folder'), 'x');

      // Act
      const [, failure] = await file.remove();

      // Assert
      expect(failure?.constructor.name).toBe('StorageFailure');
    });
  });
});
