import { mkdir, mkdtemp, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';

import { NodeScratchSpace, UNOWNED_SCRATCH_MAX_AGE_MS } from './NodeScratchSpace';

/** A space that is told which offices are running. */
class SpaceAmongOffices extends NodeScratchSpace {
  protected override isRunning(pid: number): boolean {
    return pid === 222;
  }
}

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
      named: basename(first).startsWith(`triage-${process.pid}-`),
      removed: await stat(first).then(
        () => false,
        () => true,
      ),
    }).toEqual({ existed: true, distinct: true, inRoot: true, named: true, removed: true });
  });

  describe('clearing what an office that was killed left', () => {
    let space: string;

    beforeEach(async () => {
      space = join(root, 'scratch');
      await mkdir(space);
    });

    const folder = async (name: string, at = space) => {
      await mkdir(join(at, name, 'inside'), { recursive: true });
      return join(at, name);
    };

    const left = async () => (await readdir(space)).sort();

    it('removes the folders of offices that are not running, and of this one’s process id', async () => {
      // Arrange
      await folder('harness-111-abc123');
      await folder('floor-interview-111-abc123');
      await folder(`triage-${process.pid}-abc123`);
      await folder('harness-222-abc123');

      // Act
      await new SpaceAmongOffices(dataFolderAt(space)).clear();

      // Assert
      expect(await left()).toEqual(['harness-222-abc123']);
    });

    it('removes a folder that names no office once it is old', async () => {
      // Arrange
      const old = await folder('name-abc123');
      await folder('triage-xyz789');
      const before = new Date(Date.now() - UNOWNED_SCRATCH_MAX_AGE_MS - 1000);
      await utimes(old, before, before);

      // Act
      await new SpaceAmongOffices(dataFolderAt(space)).clear();

      // Assert
      expect(await left()).toEqual(['triage-xyz789']);
    });

    it('leaves what the office did not name, files and links, and follows no link', async () => {
      // Arrange
      const outside = await folder('harness-111-out123', join(root, 'elsewhere'));
      await folder('notes');
      await folder('My-Folder-111-abc123');
      await writeFile(join(space, 'harness-111-file12'), 'x');
      await symlink(outside, join(space, 'harness-111-link12'), 'junction');
      await symlink(outside, join(await folder('harness-111-holds1'), 'link'), 'junction');

      // Act
      await new SpaceAmongOffices(dataFolderAt(space)).clear();

      // Assert
      expect({ left: await left(), outside: await readdir(outside) }).toEqual({
        left: ['My-Folder-111-abc123', 'harness-111-file12', 'harness-111-link12', 'notes'],
        outside: ['inside'],
      });
    });

    it('clears nothing when the space is a link to somewhere else', async () => {
      // Arrange
      const elsewhere = join(root, 'elsewhere');
      await folder('harness-111-abc123', elsewhere);
      await symlink(elsewhere, join(root, 'linked'), 'junction');

      // Act
      await new SpaceAmongOffices(dataFolderAt(join(root, 'linked'))).clear();

      // Assert
      expect(await readdir(elsewhere)).toEqual(['harness-111-abc123']);
    });

    it('does not fail when there is no space yet', async () => {
      // Act
      const clearing = new NodeScratchSpace(dataFolderAt(join(root, 'none'))).clear();

      // Assert
      await expect(clearing).resolves.toBeUndefined();
    });

    it('takes a running process for a running office, and one that is not there for a killed one', async () => {
      // Arrange
      await folder(`harness-${process.ppid}-abc123`);
      await folder('harness-2000000000-abc123');

      // Act
      await new NodeScratchSpace(dataFolderAt(space)).clear();

      // Assert
      expect(await left()).toEqual([`harness-${process.ppid}-abc123`]);
    });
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
