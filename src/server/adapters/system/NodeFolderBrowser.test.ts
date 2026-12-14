import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { FolderNotFoundFailure } from '../../domain/models/floor/failures/FolderNotFoundFailure';
import { NodeFolderBrowser, pathExists } from './NodeFolderBrowser';

describe('NodeFolderBrowser', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'xp-browser-'));
    await mkdir(join(root, 'zeta'));
    await mkdir(join(root, 'alpha'));
    await mkdir(join(root, '.git'));
    await writeFile(join(root, 'README.md'), 'hello');
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  it('lists the visible sub-folders of a folder in name order', async () => {
    // Arrange
    const browser = new NodeFolderBrowser({ platform: 'linux' });

    // Act
    const [listing] = await browser.list(root);

    // Assert
    expect(listing).toEqual({
      path: root,
      parent: dirname(root),
      roots: ['/'],
      folders: [
        { name: 'alpha', path: join(root, 'alpha') },
        { name: 'zeta', path: join(root, 'zeta') },
      ],
    });
  });

  it('starts at the home folder when no path is given', async () => {
    // Arrange
    const browser = new NodeFolderBrowser({ home: join(root, 'alpha'), platform: 'linux' });

    // Act
    const [listing] = await browser.list('  ');

    // Assert
    expect(listing).toEqual({ path: join(root, 'alpha'), parent: root, roots: ['/'], folders: [] });
  });

  it('has no parent at the top of the file system', async () => {
    // Arrange
    const browser = new NodeFolderBrowser({ platform: 'linux' });

    // Act
    const [listing] = await browser.list('/');

    // Assert
    expect(listing?.parent).toBeUndefined();
  });

  it('fails for a folder that does not exist', async () => {
    // Arrange
    const browser = new NodeFolderBrowser();
    const missing = join(root, 'missing');

    // Act
    const [, failure] = await browser.list(missing);

    // Assert
    expect(failure).toEqual(new FolderNotFoundFailure(missing));
  });

  it('offers the drives that exist on Windows', async () => {
    // Arrange
    const browser = new NodeFolderBrowser({
      home: root,
      platform: 'win32',
      exists: async (path) => ['C:\\', 'D:\\'].includes(path),
    });

    // Act
    const [listing] = await browser.list();

    // Assert
    expect(listing?.roots).toEqual(['C:\\', 'D:\\']);
  });

  it('checks the real drives on Windows by default', async () => {
    // Arrange
    const browser = new NodeFolderBrowser({ home: root, platform: 'win32' });

    // Act
    const [listing] = await browser.list();

    // Assert
    expect(listing?.roots).toEqual([]);
  });
});

describe('pathExists', () => {
  it('tells whether a path exists', async () => {
    // Act
    const results = await Promise.all([pathExists(tmpdir()), pathExists(join(tmpdir(), 'xp-surely-missing-folder'))]);

    // Assert
    expect(results).toEqual([true, false]);
  });
});
