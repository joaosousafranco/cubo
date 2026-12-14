import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { AppFolderFailure } from '../../domain/models/app/failures/AppFolderFailure';
import { NodeAppFolders } from './NodeAppFolders';

describe('NodeAppFolders', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'xp-app-'));
    await writeFile(join(folder, 'APP.md'), 'hello');
    await mkdir(join(folder, 'inner'));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it('reads a file right inside the folder', async () => {
    // Act
    const [text] = await new NodeAppFolders().read(folder, 'APP.md', 100);

    // Assert
    expect(text).toBe('hello');
  });

  it('refuses a folder that is not a full path, a path, a folder, a large file and a file that is not there', async () => {
    // Arrange
    const folders = new NodeAppFolders();

    // Act
    const failures = [
      (await folders.read('apps/notes', 'APP.md', 100))[1],
      (await folders.read(folder, '../APP.md', 100))[1],
      (await folders.read(folder, 'inner', 100))[1],
      (await folders.read(folder, 'APP.md', 2))[1],
      (await folders.read(folder, 'page.html', 100))[1],
    ];

    // Assert
    expect(failures).toEqual([
      new AppFolderFailure('Give the app’s folder as a full path.'),
      new AppFolderFailure('../APP.md is not a file name.'),
      new AppFolderFailure(`inner is not a file in ${folder}.`),
      new AppFolderFailure('APP.md is larger than 2 bytes.'),
      new AppFolderFailure(`There is no page.html in ${folder}.`),
    ]);
  });
});
