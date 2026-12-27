import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';

import { StorageFailure } from '../../domain/models/StorageFailure';
import { StoredIds } from '../../domain/models/StoredIds';
import { GitCommand } from '../git-command/GitCommand';
import { OfficeIgnoreFile } from '../office-ignore-file/OfficeIgnoreFile';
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

const place = { floorId: 'floor-1', taskId: 'task-1' };

function dataFolderAt(directory: string): OfficeDataFolder {
  return mock<OfficeDataFolder>({
    path: () => directory,
    floorPath: (floorId: string, ...segments: string[]) =>
      join(directory, 'floors', floorId, ...segments),
  });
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
    const store = new FileAttachmentStore(
      dataFolderAt(join(folder, 'data')),
      new StoredIds(),
      new OfficeIgnoreFile(new GitCommand()),
    );
    await store.keep(place, [shot]);
    await store.keep(place, [notes]);
    await store.keep(place, []);

    // Act
    const taken = await store.take(place);

    // Assert
    expect({ taken, again: await store.take(place) }).toEqual({
      taken: [shot, notes],
      again: [],
    });
  });

  it('keeps them in the task’s folder on its floor', async () => {
    // Arrange
    const store = new FileAttachmentStore(
      dataFolderAt(join(folder, 'data')),
      new StoredIds(),
      new OfficeIgnoreFile(new GitCommand()),
    );

    // Act
    await store.keep(place, [shot]);

    // Assert
    const path = join(folder, 'data', 'floors', 'floor-1', 'tasks', 'task-1', 'attachments.json');
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual([shot]);
  });

  it('forgets what a closed task kept', async () => {
    // Arrange
    const store = new FileAttachmentStore(
      dataFolderAt(join(folder, 'data')),
      new StoredIds(),
      new OfficeIgnoreFile(new GitCommand()),
    );
    await store.keep(place, [shot]);

    // Act
    await store.discard(place);

    // Assert
    expect(await store.take(place)).toEqual([]);
  });

  it('refuses a task or floor id that is not safe as a file name, and has nothing kept for it', async () => {
    // Arrange
    const store = new FileAttachmentStore(
      dataFolderAt(join(folder, 'data')),
      new StoredIds(),
      new OfficeIgnoreFile(new GitCommand()),
    );

    // Act
    const places = [
      { ...place, taskId: '../escape' },
      { ...place, floorId: '../escape' },
    ];
    const failures = await Promise.all(
      places.map(async (each) => (await store.keep(each, [shot]))[1]),
    );
    for (const each of places) await store.discard(each);

    // Assert
    expect({
      failures,
      taken: await Promise.all(places.map((each) => store.take(each))),
    }).toEqual({
      failures: [expect.any(StorageFailure), expect.any(StorageFailure)],
      taken: [[], []],
    });
  });

  it('ignores a kept file it cannot read', async () => {
    // Arrange
    const kept = join(folder, 'data', 'floors', 'floor-1', 'tasks', 'task-1');
    await mkdir(kept, { recursive: true });
    await writeFile(join(kept, 'attachments.json'), '{"not": "attachments"}');

    // Act
    const taken = await new FileAttachmentStore(
      dataFolderAt(join(folder, 'data')),
      new StoredIds(),
      new OfficeIgnoreFile(new GitCommand()),
    ).take(place);

    // Assert
    expect(taken).toEqual([]);
  });

  it('puts files in the folder, ignored by git, with names that do not clash or escape', async () => {
    // Arrange
    const store = new FileAttachmentStore(
      dataFolderAt(join(folder, 'data')),
      new StoredIds(),
      new OfficeIgnoreFile(new GitCommand()),
    );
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
      ignore: await readFile(join(work, '.cubo', 'attachments', '.gitignore'), 'utf8'),
      officeIgnore: existsSync(join(work, '.cubo', '.gitignore')),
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
      officeIgnore: false,
    });
  });

  it('replaces an old .cubo ignore file of only *, which hid the apps, and leaves any other one', async () => {
    // Arrange
    const store = new FileAttachmentStore(
      dataFolderAt(join(folder, 'data')),
      new StoredIds(),
      new OfficeIgnoreFile(new GitCommand()),
    );
    const old = join(folder, 'old');
    const own = join(folder, 'own');
    for (const [work, ignore] of [
      [old, '*\n'],
      [own, 'attachments/\n'],
    ] as const) {
      await mkdir(join(work, '.cubo'), { recursive: true });
      await writeFile(join(work, '.cubo', '.gitignore'), ignore);
    }

    // Act
    await store.stage(old, [notes]);
    await store.stage(own, [notes]);

    // Assert
    expect({
      old: await readFile(join(old, '.cubo', '.gitignore'), 'utf8'),
      own: await readFile(join(own, '.cubo', '.gitignore'), 'utf8'),
    }).toEqual({ old: 'attachments/\nscripts/\nproposals/\n.gitignore\n', own: 'attachments/\n' });
  });

  it('says so when it cannot put files in the folder', async () => {
    // Arrange
    const store = new FileAttachmentStore(
      dataFolderAt(join(folder, 'data')),
      new StoredIds(),
      new OfficeIgnoreFile(new GitCommand()),
    );
    await writeFile(join(folder, 'file'), 'not a folder');

    // Act
    const [, failure] = await store.stage(join(folder, 'file'), [notes]);

    // Assert
    expect(failure?.message).toMatch(/^Could not save the attachments:/);
  });

  it('says so when it is given no folder, rather than throwing', async () => {
    // Arrange
    const store = new FileAttachmentStore(
      dataFolderAt(join(folder, 'data')),
      new StoredIds(),
      new OfficeIgnoreFile(new GitCommand()),
    );

    // Act
    // @ts-expect-error a folder that is not there, as a caller that lost its workspace would pass
    const [, failure] = await store.stage(undefined, [notes]);

    // Assert
    expect(failure?.message).toMatch(/^Could not save the attachments:/);
  });
});
