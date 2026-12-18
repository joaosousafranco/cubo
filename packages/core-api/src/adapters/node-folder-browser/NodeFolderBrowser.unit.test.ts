import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { TestModels } from '../../../test/TestModels';

import { FolderExistsFailure } from '../../domain/models/FolderExistsFailure';
import { FolderNotFoundFailure } from '../../domain/models/FolderNotFoundFailure';
import { FolderNotReadableFailure } from '../../domain/models/FolderNotReadableFailure';
import { FolderNotWritableFailure } from '../../domain/models/FolderNotWritableFailure';
import { InvalidFolderNameFailure } from '../../domain/models/InvalidFolderNameFailure';
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
import { NodeFolderBrowser } from './NodeFolderBrowser';

const models = new TestModels();

type Setup = {
  readonly home?: string;
  readonly platform?: NodeJS.Platform;
  readonly exists?: (path: string) => Promise<boolean>;
  readonly makeFolder?: (path: string) => Promise<unknown>;
};

/** The browser with another home, system, or disk answers. */
class BrowserFor extends NodeFolderBrowser {
  protected override readonly home: string;
  protected override readonly platform: NodeJS.Platform;

  constructor(private readonly setup: Setup = {}) {
    super(new FileSystemErrors(), models.accessRefusalCheck, models.folderAccess);
    this.home = setup.home ?? homedir();
    this.platform = setup.platform ?? process.platform;
  }

  has(path: string): Promise<boolean> {
    return this.exists(path);
  }

  protected override exists(path: string): Promise<boolean> {
    return this.setup.exists ? this.setup.exists(path) : super.exists(path);
  }

  protected override makeFolder(path: string): Promise<unknown> {
    return this.setup.makeFolder ? this.setup.makeFolder(path) : super.makeFolder(path);
  }
}

const asRoot = process.getuid?.() === 0;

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
    const browser = new BrowserFor({ platform: 'linux' });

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
    const browser = new BrowserFor({ home: join(root, 'alpha'), platform: 'linux' });

    // Act
    const [listing] = await browser.list('  ');

    // Assert
    expect(listing).toEqual({ path: join(root, 'alpha'), parent: root, roots: ['/'], folders: [] });
  });

  it('has no parent at the top of the file system', async () => {
    // Arrange
    const browser = new BrowserFor({ platform: 'linux' });

    // Act
    const [listing] = await browser.list('/');

    // Assert
    expect(listing?.parent).toBeUndefined();
  });

  it('fails for a folder that does not exist', async () => {
    // Arrange
    const browser = new NodeFolderBrowser(
      new FileSystemErrors(),
      models.accessRefusalCheck,
      models.folderAccess,
    );
    const missing = join(root, 'missing');

    // Act
    const [, failure] = await browser.list(missing);

    // Assert
    expect(failure).toEqual(new FolderNotFoundFailure(missing));
  });

  it.skipIf(asRoot || process.platform === 'win32')(
    'says a folder the account may not open is there, with how to give it access',
    async () => {
      // Arrange
      const browser = new BrowserFor({ platform: 'linux' });
      const closed = join(root, 'zeta');
      await chmod(closed, 0o000);

      // Act
      const [, failure] = await browser.list(closed);

      // Assert
      await chmod(closed, 0o755);
      expect(failure).toEqual(
        new FolderNotReadableFailure(
          closed,
          'linux',
          `sudo chown -R "$USER" '${closed}' && sudo chmod -R u+rwX '${closed}'`,
        ),
      );
    },
  );

  it('offers the drives that exist on Windows', async () => {
    // Arrange
    const browser = new BrowserFor({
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
    const browser = new BrowserFor({ home: root, platform: 'win32' });

    // Act
    const [listing] = await browser.list();

    // Assert
    expect(listing?.roots).toEqual([]);
  });

  describe('create', () => {
    it('makes a sub-folder, trimmed of spaces, and lists it', async () => {
      // Arrange
      const browser = new BrowserFor({ platform: 'linux' });

      // Act
      const [listing] = await browser.create(root, '  billing  ');

      // Assert
      expect({ listing, exists: await browser.has(join(root, 'billing')) }).toEqual({
        listing: { path: join(root, 'billing'), parent: root, roots: ['/'], folders: [] },
        exists: true,
      });
    });

    it.each([
      [''],
      ['   '],
      ['.'],
      ['..'],
      ['a/b'],
      ['a\\b'],
      ['a:b'],
      ['a*b'],
      ['a?b'],
      ['a"b'],
      ['a<b'],
      ['a>b'],
      ['a|b'],
      ['a\u0001b'],
      ['x'.repeat(256)],
    ])('refuses the name %j', async (name) => {
      // Arrange
      const browser = new BrowserFor({ platform: 'linux' });

      // Act
      const [, failure] = await browser.create(root, name);

      // Assert
      expect(failure).toEqual(new InvalidFolderNameFailure(name.trim()));
    });

    it('refuses a name that is already taken', async () => {
      // Arrange
      const browser = new BrowserFor({ platform: 'linux' });

      // Act
      const [, failure] = await browser.create(root, 'alpha');

      // Assert
      expect(failure).toEqual(new FolderExistsFailure(join(root, 'alpha')));
    });

    it('fails when the folder to make it in does not exist', async () => {
      // Arrange
      const browser = new BrowserFor({ platform: 'linux' });
      const missing = join(root, 'missing');

      // Act
      const [, failure] = await browser.create(missing, 'billing');

      // Assert
      expect(failure).toEqual(new FolderNotFoundFailure(missing));
    });

    it('fails when the path to make it in is a file', async () => {
      // Arrange
      const browser = new BrowserFor({ platform: 'linux' });
      const file = join(root, 'README.md');

      // Act
      const [, failure] = await browser.create(file, 'billing');

      // Assert
      expect(failure).toEqual(new FolderNotFoundFailure(file));
    });

    it.each([
      [Object.assign(new Error('denied'), { code: 'EACCES' })],
      [Object.assign(new Error('read-only'), { code: 'EROFS' })],
      [new Error('no code')],
      ['not an error'],
    ])('says the folder cannot be written to when the disk refuses (%s)', async (refusal) => {
      // Arrange
      const browser = new BrowserFor({
        platform: 'linux',
        makeFolder: () => Promise.reject(refusal),
      });

      // Act
      const [, failure] = await browser.create(root, 'billing');

      // Assert
      expect(failure).toEqual(new FolderNotWritableFailure(root));
    });
  });
});

describe('exists', () => {
  it('tells whether a path exists', async () => {
    // Arrange
    const browser = new BrowserFor();

    // Act
    const results = await Promise.all([
      browser.has(tmpdir()),
      browser.has(join(tmpdir(), 'xp-surely-missing-folder')),
    ]);

    // Assert
    expect(results).toEqual([true, false]);
  });
});
