import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { TestModels } from '../../../test/TestModels';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { StoredIds } from '../../domain/models/StoredIds';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
import { FolderSnapshot } from '../folder-snapshot/FolderSnapshot';
import { ContentCheckpoints } from './ContentCheckpoints';

const models = new TestModels();

const place = { floorId: 'floor-1', taskId: 'task-1' };

describe('ContentCheckpoints', () => {
  let parent: string;
  let folder: string;
  let root: string;
  let checkpoints: ContentCheckpoints;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-content-checkpoints-'));
    folder = join(parent, 'notes');
    root = join(parent, 'floors', 'floor-1', 'tasks', 'task-1', 'snapshots');
    await mkdir(join(folder, 'src'), { recursive: true });
    await mkdir(join(folder, 'node_modules'));
    await writeFile(join(folder, 'README.md'), '# Notes\n');
    await writeFile(join(folder, 'src', 'app.ts'), 'export {};\n');
    await writeFile(join(folder, 'node_modules', 'big.js'), 'left out\n');
    await symlink('README.md', join(folder, 'readme-link'));
    checkpoints = new ContentCheckpoints(
      mock<OfficeDataFolder>({
        path: (...segments: string[]) => join(parent, ...segments),
        floorPath: (floorId: string, ...segments: string[]) =>
          join(parent, 'floors', floorId, ...segments),
      }),
      new FolderSnapshot(new FileSystemErrors(), models.accessRefusalCheck),
      models.taskCopyMerge,
      new StoredIds(),
    );
  });

  afterEach(async () => {
    await rm(parent, { recursive: true, force: true });
  });

  it('lists the files that differ from a checkpoint, links and linked folders included or left out', async () => {
    // Arrange
    await checkpoints.take(place, folder, 'turn-1');
    await writeFile(join(folder, 'README.md'), '# Changed\n');
    await writeFile(join(folder, 'src', 'new.ts'), 'new\n');
    await rm(join(folder, 'readme-link'));
    await writeFile(join(folder, 'node_modules', 'big.js'), 'still left out\n');

    // Act
    const [changed] = await checkpoints.changed(place, folder, 'turn-1');

    // Assert
    expect(changed).toEqual(['README.md', 'readme-link', 'src/new.ts']);
  });

  it('puts the files back as a checkpoint kept them: changed and deleted ones restored, new ones removed', async () => {
    // Arrange
    await checkpoints.take(place, folder, 'turn-1');
    await writeFile(join(folder, 'README.md'), '# Changed\n');
    await checkpoints.take(place, folder, 'turn-2');
    await rm(join(folder, 'src'), { recursive: true });
    await rm(join(folder, 'readme-link'));
    await writeFile(join(folder, 'new.ts'), 'new\n');

    // Act
    const [, failure] = await checkpoints.restore(place, folder, 'turn-1');

    // Assert
    expect(failure).toBeUndefined();
    expect(await readFile(join(folder, 'README.md'), 'utf8')).toBe('# Notes\n');
    expect(await readFile(join(folder, 'src', 'app.ts'), 'utf8')).toBe('export {};\n');
    expect(await readlink(join(folder, 'readme-link'))).toBe('README.md');
    expect(existsSync(join(folder, 'new.ts'))).toBe(false);
    const [changed] = await checkpoints.changed(place, folder, 'turn-1');
    expect(changed).toEqual([]);
  });

  it('refuses names that are not valid', async () => {
    // Act
    const [, failure] = await checkpoints.take({ ...place, taskId: '../task' }, folder, 'turn-1');

    // Assert
    expect(failure).toEqual(new WorkspaceFailure('That checkpoint name is not valid.'));
  });

  it.each([
    ['a turn it never kept', place, 'turn-9'],
    ['a task id that is not valid', { ...place, taskId: '../task' }, 'turn-1'],
    ['a floor id that is not valid', { ...place, floorId: '../floor' }, 'turn-1'],
  ])('has no checkpoint for %s', async (_, at, label) => {
    // Arrange
    await checkpoints.take(place, folder, 'turn-1');

    // Act
    const [, changedFailure] = await checkpoints.changed(at, folder, label);
    const [, restoreFailure] = await checkpoints.restore(at, folder, label);

    // Assert
    expect(changedFailure).toEqual(new WorkspaceFailure('That turn has no checkpoint.'));
    expect(restoreFailure).toEqual(new WorkspaceFailure('That turn has no checkpoint.'));
  });

  it('fails when a checkpoint cannot be read', async () => {
    // Arrange
    await checkpoints.take(place, folder, 'turn-1');
    await writeFile(join(root, 'turns', 'turn-1.json'), 'not json');

    // Act
    const [, failure] = await checkpoints.changed(place, folder, 'turn-1');

    // Assert
    expect(failure?.message).toMatch(/^The checkpoint could not be read: /);
  });

  it('fails when the folder cannot be read', async () => {
    // Arrange
    await checkpoints.take(place, folder, 'turn-1');
    const gone = join(parent, 'gone');

    // Act
    const [, takeFailure] = await checkpoints.take(place, gone, 'turn-2');
    const [, changedFailure] = await checkpoints.changed(place, gone, 'turn-1');
    const [, restoreFailure] = await checkpoints.restore(place, gone, 'turn-1');

    // Assert
    expect(takeFailure?.message).toMatch(/^The checkpoint could not be taken: /);
    expect(changedFailure?.message).toMatch(/^The checkpoint could not be compared: /);
    expect(restoreFailure?.message).toMatch(/^The checkpoint could not be put back: /);
  });

  it('keeps the checkpoints in the task’s folder on its floor', async () => {
    // Act
    await checkpoints.take(place, folder, 'turn-1');

    // Assert
    expect(existsSync(join(root, 'turns', 'turn-1.json'))).toBe(true);
  });

  it('forgets every checkpoint of a task, and ignores a name that is not valid', async () => {
    // Arrange
    await checkpoints.take(place, folder, 'turn-1');

    // Act
    await checkpoints.drop(place);
    await checkpoints.drop({ ...place, taskId: '../task' });
    await checkpoints.drop({ ...place, floorId: '../floor' });

    // Assert
    expect(existsSync(root)).toBe(false);
  });
});
