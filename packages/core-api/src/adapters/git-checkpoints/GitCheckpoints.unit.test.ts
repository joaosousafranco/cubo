import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import { GitCommand } from '../git-command/GitCommand';
import { GitCheckpoints } from './GitCheckpoints';

class MissingGit extends GitCommand {
  protected override readonly program = 'no-such-git';
}

const dataIn = (data: string) =>
  mock<OfficeDataFolder>({ path: (...segments: string[]) => join(data, ...segments) });

describe('GitCheckpoints', () => {
  let parent: string;
  let folder: string;
  let root: string;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-checkpoints-'));
    folder = join(parent, 'shop');
    root = join(parent, 'checkpoints');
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
    const checkpoints = new GitCheckpoints(dataIn(parent), new GitCommand());
    await checkpoints.take('task-1', folder, 'turn-1');
    await writeFile(join(folder, 'cart.ts'), 'two');
    await checkpoints.take('task-1', folder, 'turn-2');
    await writeFile(join(folder, 'cart.ts'), 'three');
    await writeFile(join(folder, 'new.ts'), 'new');
    await rm(join(folder, 'old.ts'));
    await mkdir(join(folder, 'dist'));
    await writeFile(join(folder, 'dist', 'out.js'), 'built');
    await writeFile(join(folder, 'node_modules', 'lib.js'), 'updated');

    // Act
    const [changed] = await checkpoints.changed('task-1', folder, 'turn-1');
    const [, failure] = await checkpoints.restore('task-1', folder, 'turn-1');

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

  it('refuses names that are not plain, turns it never kept, and says when git is not there', async () => {
    // Arrange
    const checkpoints = new GitCheckpoints(dataIn(parent), new GitCommand());
    await checkpoints.take('task-1', folder, 'turn-1');

    // Act
    const failures = [
      (await checkpoints.take('../up', folder, 'turn-1'))[1],
      (await checkpoints.take('task-1', folder, 'a/b'))[1],
      (await checkpoints.changed('task-2', folder, 'turn-1'))[1],
      (await checkpoints.restore('task-1', folder, '../x'))[1],
      (await checkpoints.restore('task-1', folder, 'turn-9'))[1]?.message.startsWith(
        'git --git-dir',
      ),
      (await checkpoints.changed('task-1', folder, 'turn-9'))[1]?.message.startsWith(
        'git --git-dir',
      ),
      (await checkpoints.take('task-1', join(parent, 'gone'), 'turn-2'))[1]?.name,
      (
        await new GitCheckpoints(dataIn(join(parent, 'other')), new MissingGit()).take(
          'task-1',
          folder,
          'turn-1',
        )
      )[1]?.message.startsWith('git is not available'),
    ];

    // Assert
    expect(failures).toEqual([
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
    const checkpoints = new GitCheckpoints(dataIn(parent), new GitCommand());
    await checkpoints.take('task-1', folder, 'turn-1');

    // Act
    await checkpoints.drop('task-1');
    await checkpoints.drop('..');

    // Assert
    expect({ kept: existsSync(join(root, 'task-1')), root: existsSync(root) }).toEqual({
      kept: false,
      root: true,
    });
  });
});
