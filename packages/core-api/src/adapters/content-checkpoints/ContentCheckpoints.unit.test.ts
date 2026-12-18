import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from '@jsfsi-core/ts-crossplatform';
import { TestModels } from '../../../test/TestModels';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
import { FolderSnapshot } from '../folder-snapshot/FolderSnapshot';
import { ContentCheckpoints } from './ContentCheckpoints';

const models = new TestModels();

describe('ContentCheckpoints', () => {
  let parent: string;
  let folder: string;
  let root: string;
  let checkpoints: ContentCheckpoints;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-content-checkpoints-'));
    folder = join(parent, 'notes');
    root = join(parent, 'snapshots');
    await mkdir(join(folder, 'src'), { recursive: true });
    await mkdir(join(folder, 'node_modules'));
    await writeFile(join(folder, 'README.md'), '# Notes\n');
    await writeFile(join(folder, 'src', 'app.ts'), 'export {};\n');
    await writeFile(join(folder, 'node_modules', 'big.js'), 'left out\n');
    await symlink('README.md', join(folder, 'readme-link'));
    checkpoints = new ContentCheckpoints(
      mock<OfficeDataFolder>({ path: (...segments: string[]) => join(parent, ...segments) }),
      new FolderSnapshot(new FileSystemErrors(), models.accessRefusalCheck),
      models.taskCopyMerge,
    );
  });

  afterEach(async () => {
    await rm(parent, { recursive: true, force: true });
  });

  it('lists the files that differ from a checkpoint, links and linked folders included or left out', async () => {
    // Arrange
    await checkpoints.take('task-1', folder, 'turn-1');
    await writeFile(join(folder, 'README.md'), '# Changed\n');
    await writeFile(join(folder, 'src', 'new.ts'), 'new\n');
    await rm(join(folder, 'readme-link'));
    await writeFile(join(folder, 'node_modules', 'big.js'), 'still left out\n');

    // Act
    const [changed] = await checkpoints.changed('task-1', folder, 'turn-1');

    // Assert
    expect(changed).toEqual(['README.md', 'readme-link', 'src/new.ts']);
  });

  it('puts the files back as a checkpoint kept them: changed and deleted ones restored, new ones removed', async () => {
    // Arrange
    await checkpoints.take('task-1', folder, 'turn-1');
    await writeFile(join(folder, 'README.md'), '# Changed\n');
    await checkpoints.take('task-1', folder, 'turn-2');
    await rm(join(folder, 'src'), { recursive: true });
    await rm(join(folder, 'readme-link'));
    await writeFile(join(folder, 'new.ts'), 'new\n');

    // Act
    const [, failure] = await checkpoints.restore('task-1', folder, 'turn-1');

    // Assert
    expect(failure).toBeUndefined();
    expect(await readFile(join(folder, 'README.md'), 'utf8')).toBe('# Notes\n');
    expect(await readFile(join(folder, 'src', 'app.ts'), 'utf8')).toBe('export {};\n');
    expect(await readlink(join(folder, 'readme-link'))).toBe('README.md');
    expect(existsSync(join(folder, 'new.ts'))).toBe(false);
    const [changed] = await checkpoints.changed('task-1', folder, 'turn-1');
    expect(changed).toEqual([]);
  });

  it('refuses names that are not valid', async () => {
    // Act
    const [, failure] = await checkpoints.take('../task', folder, 'turn-1');

    // Assert
    expect(failure).toEqual(new WorkspaceFailure('That checkpoint name is not valid.'));
  });

  it.each([
    ['a turn it never kept', 'task-1', 'turn-9'],
    ['a task id that is not valid', '../task', 'turn-1'],
  ])('has no checkpoint for %s', async (_, taskId, label) => {
    // Arrange
    await checkpoints.take('task-1', folder, 'turn-1');

    // Act
    const [, changedFailure] = await checkpoints.changed(taskId, folder, label);
    const [, restoreFailure] = await checkpoints.restore(taskId, folder, label);

    // Assert
    expect(changedFailure).toEqual(new WorkspaceFailure('That turn has no checkpoint.'));
    expect(restoreFailure).toEqual(new WorkspaceFailure('That turn has no checkpoint.'));
  });

  it('fails when a checkpoint cannot be read', async () => {
    // Arrange
    await checkpoints.take('task-1', folder, 'turn-1');
    await writeFile(join(root, 'task-1', 'turns', 'turn-1.json'), 'not json');

    // Act
    const [, failure] = await checkpoints.changed('task-1', folder, 'turn-1');

    // Assert
    expect(failure?.message).toMatch(/^The checkpoint could not be read: /);
  });

  it('fails when the folder cannot be read', async () => {
    // Arrange
    await checkpoints.take('task-1', folder, 'turn-1');
    const gone = join(parent, 'gone');

    // Act
    const [, takeFailure] = await checkpoints.take('task-1', gone, 'turn-2');
    const [, changedFailure] = await checkpoints.changed('task-1', gone, 'turn-1');
    const [, restoreFailure] = await checkpoints.restore('task-1', gone, 'turn-1');

    // Assert
    expect(takeFailure?.message).toMatch(/^The checkpoint could not be taken: /);
    expect(changedFailure?.message).toMatch(/^The checkpoint could not be compared: /);
    expect(restoreFailure?.message).toMatch(/^The checkpoint could not be put back: /);
  });

  it('forgets every checkpoint of a task, and ignores a name that is not valid', async () => {
    // Arrange
    await checkpoints.take('task-1', folder, 'turn-1');

    // Act
    await checkpoints.drop('task-1');
    await checkpoints.drop('../task');

    // Assert
    expect(existsSync(join(root, 'task-1'))).toBe(false);
  });
});
