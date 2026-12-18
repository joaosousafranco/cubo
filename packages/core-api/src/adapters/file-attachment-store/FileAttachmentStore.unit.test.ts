import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';

import { StorageFailure } from '../../domain/models/StorageFailure';
import { FileAttachmentStore } from './FileAttachmentStore';

const shot = {
  name: 'shot.png',
  mediaType: 'image/png',
  data: Buffer.from('png bytes').toString('base64'),
};
const notes = {
  name: 'notes.txt',
  mediaType: 'text/plain',
  data: Buffer.from('hello').toString('base64'),
};

function dataFolderAt(directory: string): OfficeDataFolder {
  return mock<OfficeDataFolder>({ path: () => directory });
}

describe('FileAttachmentStore', () => {
  let folder: string;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'xp-attachments-'));
  });

  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it('keeps a task’s attachments, in order, until its next turn takes them', async () => {
    // Arrange
    const store = new FileAttachmentStore(dataFolderAt(join(folder, 'data')));
    await store.keep('task-1', [shot]);
    await store.keep('task-1', [notes]);
    await store.keep('task-1', []);

    // Act
    const taken = await store.take('task-1');

    // Assert
    expect({ taken, again: await store.take('task-1') }).toEqual({
      taken: [shot, notes],
      again: [],
    });
  });

  it('forgets what a closed task kept', async () => {
    // Arrange
    const store = new FileAttachmentStore(dataFolderAt(join(folder, 'data')));
    await store.keep('task-1', [shot]);

    // Act
    await store.discard('task-1');

    // Assert
    expect(await store.take('task-1')).toEqual([]);
  });

  it('refuses a task id that is not safe as a file name, and has nothing kept for it', async () => {
    // Arrange
    const store = new FileAttachmentStore(dataFolderAt(join(folder, 'data')));

    // Act
    const [, failure] = await store.keep('../escape', [shot]);
    await store.discard('../escape');

    // Assert
    expect({ failure, taken: await store.take('../escape') }).toEqual({
      failure: expect.any(StorageFailure),
      taken: [],
    });
  });

  it('ignores a kept file it cannot read', async () => {
    // Arrange
    await mkdir(join(folder, 'data'));
    await writeFile(join(folder, 'data', 'task-1.json'), '{"not": "attachments"}');

    // Act
    const taken = await new FileAttachmentStore(dataFolderAt(join(folder, 'data'))).take('task-1');

    // Assert
    expect(taken).toEqual([]);
  });

  it('puts files in the folder, ignored by git, with names that do not clash or escape', async () => {
    // Arrange
    const store = new FileAttachmentStore(dataFolderAt(join(folder, 'data')));
    const work = join(folder, 'work');
    await mkdir(work);

    // Act
    const [paths] = await store.stage(work, [
      notes,
      { ...notes, name: '../../NOTES.txt' },
      { ...notes, name: 'C:\\Users\\a\\report' },
      { ...notes, name: '..' },
      { ...notes, name: 'what?.md' },
      { ...notes, name: 'tab\there.txt' },
    ]);

    // Assert
    expect({
      paths,
      content: await readFile(join(work, '.cubo', 'attachments', 'notes.txt'), 'utf8'),
      ignore: await readFile(join(work, '.cubo', '.gitignore'), 'utf8'),
    }).toEqual({
      paths: [
        '.cubo/attachments/notes.txt',
        '.cubo/attachments/NOTES-2.txt',
        '.cubo/attachments/report',
        '.cubo/attachments/attachment',
        '.cubo/attachments/what_.md',
        '.cubo/attachments/tab_here.txt',
      ],
      content: 'hello',
      ignore: '*\n',
    });
  });

  it('says so when it cannot put files in the folder', async () => {
    // Arrange
    const store = new FileAttachmentStore(dataFolderAt(join(folder, 'data')));
    await writeFile(join(folder, 'file'), 'not a folder');

    // Act
    const [, failure] = await store.stage(join(folder, 'file'), [notes]);

    // Assert
    expect(failure?.message).toMatch(/^Could not save the attachments:/);
  });
});
