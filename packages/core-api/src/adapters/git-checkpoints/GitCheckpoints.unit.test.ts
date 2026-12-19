import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { StoredIds } from '../../domain/models/StoredIds';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import { GitCommand } from '../git-command/GitCommand';
import { GitCheckpoints } from './GitCheckpoints';

class MissingGit extends GitCommand {
  protected override readonly program = 'no-such-git';
}

const dataIn = (data: string) =>
  mock<OfficeDataFolder>({
    path: (...segments: string[]) => join(data, ...segments),
    floorPath: (floorId: string, ...segments: string[]) =>
      join(data, 'floors', floorId, ...segments),
  });

const place = { floorId: 'floor-1', taskId: 'task-1' };

describe('GitCheckpoints', () => {
  let parent: string;
  let folder: string;
  let root: string;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-checkpoints-'));
    folder = join(parent, 'shop');
    root = join(parent, 'floors', 'floor-1', 'tasks', 'task-1', 'checkpoints');
    await mkdir(join(folder, 'node_modules'), { recursive: true });
    await writeFile(join(folder, 'cart.ts'), 'one');
    await writeFile(join(folder, 'old.ts'), 'old');
    await writeFile(join(folder, '.gitignore'), 'dist/\n');
    await writeFile(join(folder, 'node_modules', 'lib.js'), 'lib');
  });

  afterEach(async () => {
    await rm(parent, { recursive: true, force: true });
  });

  it('keeps the files as a turn left them, says what changed since and puts them back', async () => {
    // Arrange
    const checkpoints = new GitCheckpoints(dataIn(parent), new GitCommand(), new StoredIds());
    await checkpoints.take(place, folder, 'turn-1');
    await writeFile(join(folder, 'cart.ts'), 'two');
    await checkpoints.take(place, folder, 'turn-2');
    await writeFile(join(folder, 'cart.ts'), 'three');
    await writeFile(join(folder, 'new.ts'), 'new');
    await rm(join(folder, 'old.ts'));
    await mkdir(join(folder, 'dist'));
    await writeFile(join(folder, 'dist', 'out.js'), 'built');
    await writeFile(join(folder, 'node_modules', 'lib.js'), 'updated');

    // Act
    const [changed] = await checkpoints.changed(place, folder, 'turn-1');
    const [, failure] = await checkpoints.restore(place, folder, 'turn-1');

    // Assert
    expect({
      changed,
      failure,
      cart: await readFile(join(folder, 'cart.ts'), 'utf8'),
      old: await readFile(join(folder, 'old.ts'), 'utf8'),
      added: existsSync(join(folder, 'new.ts')),
      ignored: await readFile(join(folder, 'dist', 'out.js'), 'utf8'),
      leftOut: await readFile(join(folder, 'node_modules', 'lib.js'), 'utf8'),
    }).toEqual({
      changed: ['cart.ts', 'new.ts', 'old.ts'],
      failure: undefined,
      cart: 'one',
      old: 'old',
      added: false,
      ignored: 'built',
      leftOut: 'updated',
    });
  });

  it('keeps the checkpoints in the task’s folder on its floor', async () => {
    // Arrange
    const checkpoints = new GitCheckpoints(dataIn(parent), new GitCommand(), new StoredIds());

    // Act
    await checkpoints.take(place, folder, 'turn-1');

    // Assert
    expect(existsSync(join(root, 'HEAD'))).toBe(true);
  });

  it('refuses names that are not plain, turns it never kept, and says when git is not there', async () => {
    // Arrange
    const checkpoints = new GitCheckpoints(dataIn(parent), new GitCommand(), new StoredIds());
    await checkpoints.take(place, folder, 'turn-1');

    // Act
    const failures = [
      (await checkpoints.take({ ...place, taskId: '../up' }, folder, 'turn-1'))[1],
      (await checkpoints.take({ ...place, floorId: '../up' }, folder, 'turn-1'))[1],
      (await checkpoints.take(place, folder, 'a/b'))[1],
      (await checkpoints.changed({ ...place, taskId: 'task-2' }, folder, 'turn-1'))[1],
      (await checkpoints.restore(place, folder, '../x'))[1],
      (await checkpoints.restore(place, folder, 'turn-9'))[1]?.message.startsWith('git --git-dir'),
      (await checkpoints.changed(place, folder, 'turn-9'))[1]?.message.startsWith('git --git-dir'),
      (await checkpoints.take(place, join(parent, 'gone'), 'turn-2'))[1]?.name,
      (
        await new GitCheckpoints(
          dataIn(join(parent, 'other')),
          new MissingGit(),
          new StoredIds(),
        ).take(place, folder, 'turn-1')
      )[1]?.message.startsWith('git is not available'),
    ];

    // Assert
    expect(failures).toEqual([
      new WorkspaceFailure('That checkpoint name is not valid.'),
      new WorkspaceFailure('That checkpoint name is not valid.'),
      new WorkspaceFailure('That checkpoint name is not valid.'),
      new WorkspaceFailure('That turn has no checkpoint.'),
      new WorkspaceFailure('That turn has no checkpoint.'),
      true,
      true,
      'WorkspaceFailure',
      true,
    ]);
  });

  it('forgets a task’s checkpoints, and leaves alone a name that is not plain', async () => {
    // Arrange
    const checkpoints = new GitCheckpoints(dataIn(parent), new GitCommand(), new StoredIds());
    await checkpoints.take(place, folder, 'turn-1');

    // Act
    await checkpoints.drop(place);
    await checkpoints.drop({ floorId: 'floor-1', taskId: '..' });
    await checkpoints.drop({ floorId: '..', taskId: 'task-1' });

    // Assert
    expect({ kept: existsSync(root), floors: existsSync(join(parent, 'floors')) }).toEqual({
      kept: false,
      floors: true,
    });
  });
});
