import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ContentStore } from './ContentStore';

describe('ContentStore', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'xp-store-'));
    await writeFile(join(root, 'README.md'), '# Orders\n');
    await writeFile(join(root, 'app.ts'), 'export {};\n');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  describe('ContentStore', () => {
    it('keeps a file once by its hash and writes it back elsewhere', async () => {
      // Arrange
      const store = new ContentStore(join(root, 'store'));

      // Act
      await store.put(join(root, 'README.md'), 'abcdef');
      await store.put(join(root, 'app.ts'), 'abcdef');
      await store.copyTo('abcdef', join(root, 'out', 'again.md'));

      // Assert
      expect(store.has('abcdef')).toBe(true);
      expect(store.has('fedcba')).toBe(false);
      expect((await store.read('abcdef')).toString()).toBe('# Orders\n');
      expect(await readFile(join(root, 'out', 'again.md'), 'utf8')).toBe('# Orders\n');
    });
  });
});
