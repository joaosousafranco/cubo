import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NodeFileStamps } from './NodeFileStamps';

class OneFileStamps extends NodeFileStamps {
  protected override readonly maxFiles = 1;
}

describe('NodeFileStamps', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'stamps-'));
    await mkdir(join(root, 'src', 'node_modules', 'dep'), { recursive: true });
    await mkdir(join(root, '.git'), { recursive: true });
    await writeFile(join(root, 'src', 'a.ts'), 'a');
    await writeFile(join(root, 'src', 'node_modules', 'dep', 'index.js'), 'x');
    await writeFile(join(root, 'README.md'), 'readme');
    await writeFile(join(root, '.git', 'HEAD'), 'ref');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('stamps each file under folders and files, leaving out installed packages and what is not there', async () => {
    // Arrange
    const stamps = new NodeFileStamps();

    // Act
    const listed = await stamps.stamps(root, ['src', 'README.md', 'missing', 'README.md']);

    // Assert
    expect(listed.split('\n').map((line) => line.split('\t')[0])).toEqual([
      'README.md',
      'src/a.ts',
    ]);
  });

  it('changes a file’s stamp when the file changes', async () => {
    // Arrange
    const stamps = new NodeFileStamps();
    const before = await stamps.stamps(root, ['src']);

    // Act
    await writeFile(join(root, 'src', 'a.ts'), 'longer');
    await utimes(join(root, 'src', 'a.ts'), new Date(2030, 0, 1), new Date(2030, 0, 1));
    const after = await stamps.stamps(root, ['src']);

    // Assert
    expect(after).not.toEqual(before);
  });

  it('stops at the most files it looks at', async () => {
    // Arrange
    const stamps = new OneFileStamps();

    // Act
    const listed = await stamps.stamps(root, ['README.md', 'src']);

    // Assert
    expect(listed.split('\n').map((line) => line.split('\t')[0])).toEqual(['README.md']);
  });
});
