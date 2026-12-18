import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { StorageFailure } from '../../domain/models/StorageFailure';
import { NodeFolderRemover } from './NodeFolderRemover';

describe('NodeFolderRemover', () => {
  let parent: string;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'cubo-remove-'));
  });

  afterEach(async () => {
    await rm(parent, { recursive: true, force: true });
  });

  it('tells a link from a folder, and a missing path from both', async () => {
    // Arrange
    const folder = join(parent, 'shop');
    await mkdir(folder);
    await symlink(folder, join(parent, 'link'), 'junction');
    const remover = new NodeFolderRemover();

    // Act
    const links = await Promise.all(
      [folder, join(parent, 'link'), join(parent, 'missing')].map((path) => remover.isLink(path)),
    );

    // Assert
    expect(links).toEqual([false, true, false]);
  });

  it('deletes a folder with everything in it, takes a missing one in its stride, and reports what it cannot delete', async () => {
    // Arrange
    const folder = join(parent, 'shop');
    await mkdir(join(folder, 'src'), { recursive: true });
    await writeFile(join(folder, 'src', 'a.ts'), 'x');
    const remover = new NodeFolderRemover();

    // Act
    const removed = await remover.remove(folder);
    const missing = await remover.remove(join(parent, 'missing'));
    const [, refused] = await remover.remove('\u0000');

    // Assert
    expect({ removed: removed[1], missing: missing[1], gone: existsSync(folder), refused }).toEqual(
      {
        removed: undefined,
        missing: undefined,
        gone: false,
        refused: expect.any(StorageFailure),
      },
    );
  });
});
