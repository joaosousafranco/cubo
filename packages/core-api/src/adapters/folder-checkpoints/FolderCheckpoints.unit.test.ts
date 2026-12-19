import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import { FakeCheckpoints } from '../../../test/FakeCheckpoints';
import type { ContentCheckpoints } from '../content-checkpoints/ContentCheckpoints';
import type { GitCheckpoints } from '../git-checkpoints/GitCheckpoints';
import { FolderCheckpoints } from './FolderCheckpoints';

const first = { floorId: 'floor-1', taskId: 'task-1' };
const second = { floorId: 'floor-2', taskId: 'task-2' };

describe('FolderCheckpoints', () => {
  let parent: string;
  let repository: string;
  let plain: string;
  let git: FakeCheckpoints;
  let content: FakeCheckpoints;
  let checkpoints: FolderCheckpoints;

  beforeEach(async () => {
    parent = await mkdtemp(join(tmpdir(), 'xp-folder-checkpoints-'));
    repository = join(parent, 'orders-api');
    plain = join(parent, 'notes');
    await mkdir(join(repository, '.git'), { recursive: true });
    await mkdir(plain);
    git = new FakeCheckpoints();
    git.differing = ['from-git.ts'];
    content = new FakeCheckpoints();
    content.differing = ['from-content.ts'];
    checkpoints = new FolderCheckpoints(
      mock<GitCheckpoints>(git),
      mock<ContentCheckpoints>(content),
    );
  });

  afterEach(async () => {
    await rm(parent, { recursive: true, force: true });
  });

  it('keeps a repository’s checkpoints with git and a plain folder’s by content', async () => {
    // Act
    await checkpoints.take(first, repository, 'turn-1');
    await checkpoints.take(second, plain, 'turn-1');
    const [inRepository] = await checkpoints.changed(first, repository, 'turn-1');
    const [inPlain] = await checkpoints.changed(second, plain, 'turn-1');
    await checkpoints.restore(first, repository, 'turn-1');
    await checkpoints.restore(second, plain, 'turn-1');

    // Assert
    expect(inRepository).toEqual(['from-git.ts']);
    expect(inPlain).toEqual(['from-content.ts']);
    expect(git.restored).toEqual([{ ...first, folder: repository, label: 'turn-1' }]);
    expect(content.restored).toEqual([{ ...second, folder: plain, label: 'turn-1' }]);
  });

  it('drops a task’s checkpoints from both', async () => {
    // Act
    await checkpoints.drop(first);

    // Assert
    expect(git.dropped).toEqual([first]);
    expect(content.dropped).toEqual([first]);
  });
});
