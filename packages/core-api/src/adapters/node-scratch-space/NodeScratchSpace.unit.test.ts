import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';

import { NodeScratchSpace } from './NodeScratchSpace';

function dataFolderAt(directory: string): OfficeDataFolder {
  return mock<OfficeDataFolder>({ globalPath: () => directory });
}

describe('NodeScratchSpace', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'cubo-scratch-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('makes a fresh folder per question and removes it with its files', async () => {
    // Arrange
    const scratch = new NodeScratchSpace(dataFolderAt(join(root, 'scratch')));

    // Act
    const first = await scratch.create('triage');
    const second = await scratch.create('triage');
    await writeFile(join(first, 'notes.txt'), 'x');
    const existed = (await stat(first)).isDirectory();
    await scratch.remove(first);

    // Assert
    expect({
      existed,
      distinct: first !== second,
      inRoot: dirname(first) === join(root, 'scratch'),
      named: basename(first).startsWith('triage-'),
      removed: await stat(first).then(
        () => false,
        () => true,
      ),
    }).toEqual({ existed: true, distinct: true, inRoot: true, named: true, removed: true });
  });

  it('does not fail when the folder is already gone', async () => {
    // Arrange
    const scratch = new NodeScratchSpace(dataFolderAt(root));

    // Act
    const removing = scratch.remove(join(root, 'missing'));

    // Assert
    await expect(removing).resolves.toBeUndefined();
  });

  it('does not fail when the folder cannot be removed', async () => {
    // Arrange
    const scratch = new NodeScratchSpace(dataFolderAt(root));

    // Act
    const removing = scratch.remove(join(root, 'bad\0name'));

    // Assert
    await expect(removing).resolves.toBeUndefined();
  });
});
