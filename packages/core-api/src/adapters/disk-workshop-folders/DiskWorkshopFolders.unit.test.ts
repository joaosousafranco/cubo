import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';

import { StorageFailure } from '../../domain/models/StorageFailure';
import { DiskWorkshopFolders } from './DiskWorkshopFolders';

let parent: string;

beforeEach(async () => {
  parent = await mkdtemp(join(tmpdir(), 'cubo-workshops-'));
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

function dataFolderAt(directory: string): OfficeDataFolder {
  return mock<OfficeDataFolder>({ globalPath: () => directory });
}

describe('DiskWorkshopFolders', () => {
  it('makes a folder per workshop, writes and reads its draft, and removes it', async () => {
    // Arrange
    const folders = new DiskWorkshopFolders(dataFolderAt(join(parent, 'workshops')));

    // Act
    const [folder] = await folders.create('w-1');
    const [, written] = await folders.write(folder!, 'AGENT.md', 'draft');
    const read = await folders.read(folder!, '../AGENT.md');
    const missing = await folders.read(folder!, 'SKILL.md');
    await folders.remove(folder!);

    // Assert
    expect({ written, read, missing, left: await readdir(join(parent, 'workshops')) }).toEqual({
      written: undefined,
      read: 'draft',
      missing: undefined,
      left: [],
    });
  });

  it('refuses an id that is a path, says when it cannot write, and clears every folder', async () => {
    // Arrange
    const blocked = join(parent, 'file');
    await writeFile(blocked, 'not a folder');
    const folders = new DiskWorkshopFolders(dataFolderAt(join(parent, 'workshops')));
    const [made] = await folders.create('w-1');

    // Act
    const [, path] = await folders.create('../w');
    const [, notFolder] = await new DiskWorkshopFolders(dataFolderAt(blocked)).create('w-2');
    const [, write] = await folders.write(join(parent, 'missing'), 'AGENT.md', 'x');
    await folders.clear();

    // Assert
    expect({
      made: made?.endsWith('w-1'),
      failures: [path, notFolder, write].map((failure) => failure instanceof StorageFailure),
      left: await readdir(parent),
    }).toEqual({ made: true, failures: [true, true, true], left: ['file'] });
  });
});
