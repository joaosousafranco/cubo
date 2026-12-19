import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { JsonFile } from './JsonFile';

let root: string;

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
  });
});
