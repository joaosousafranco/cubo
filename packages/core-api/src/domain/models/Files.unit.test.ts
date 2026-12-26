import { TestModels } from '../../../test/TestModels';
import { MAX_READ_BYTES } from './Files';
import { InvalidPathFailure } from './InvalidPathFailure';

const models = new TestModels();

const bytes = (text: string) => new TextEncoder().encode(text);

describe('Files', () => {
  describe('relativePath', () => {
    it.each([
      [undefined, ''],
      ['', ''],
      ['./src//app.ts/', 'src/app.ts'],
      ['src\\web\\main.ts', 'src/web/main.ts'],
      ['a..b/c', 'a..b/c'],
    ])('keeps %j as %j', (raw, expected) => {
      // Act
      const [path] = models.files.relativePath(raw);

      // Assert
      expect(path).toBe(expected);
    });

    it.each(['/etc/passwd', '../outside', 'src/../../outside', 'a\0b', '\\\\server\\share'])(
      'refuses %j',
      (raw) => {
        // Act
        const [, failure] = models.files.relativePath(raw);

        // Assert
        expect(failure).toBeInstanceOf(InvalidPathFailure);
      },
    );
  });

  describe('relativePath on Windows', () => {
    it.each([
      'C:/Windows',
      'c:secret',
      'README.md:stream',
      'a/.git::$INDEX_ALLOCATION/config',
      'a:b/c',
    ])('refuses %j', (raw) => {
      // Arrange
      const windows = new TestModels();
      windows.hostPlatform.windows = true;

      // Act
      const [, failure] = windows.files.relativePath(raw);

      // Assert
      expect(failure).toBeInstanceOf(InvalidPathFailure);
    });
  });

  describe('relativePath elsewhere', () => {
    it.each(['a:b.txt', 'c:secret', 'dir/name:x/file'])('keeps %j, a plain name', (raw) => {
      // Act
      const [path, failure] = models.files.relativePath(raw);

      // Assert
      expect([path, failure]).toEqual([raw, undefined]);
    });
  });

  describe('childPath', () => {
    it('joins a name to a folder, or keeps it at the top', () => {
      // Act
      const paths = [models.files.childPath('', 'src'), models.files.childPath('src', 'app.ts')];

      // Assert
      expect(paths).toEqual(['src', 'src/app.ts']);
    });
  });

  describe('sortEntries', () => {
    it('puts folders first, each kind by name', () => {
      // Act
      const sorted = models.files.sortEntries([
        { name: 'b.ts', path: 'b.ts', kind: 'file' },
        { name: 'src', path: 'src', kind: 'folder' },
        { name: 'a.ts', path: 'a.ts', kind: 'file' },
        { name: 'docs', path: 'docs', kind: 'folder' },
      ]);

      // Assert
      expect(sorted.map((entry) => entry.name)).toEqual(['docs', 'src', 'a.ts', 'b.ts']);
    });
  });

  describe('contentOf', () => {
    it('reads text, and knows binary and too large files', () => {
      // Act
      const contents = [
        models.files.contentOf(bytes('héllo'), 6),
        models.files.contentOf(new Uint8Array([1, 0, 2]), 3),
        models.files.contentOf(new Uint8Array(), MAX_READ_BYTES + 1),
      ];

      // Assert
      expect(contents).toEqual([
        { kind: 'text', text: 'héllo', size: 6 },
        { kind: 'binary', size: 3 },
        { kind: 'tooLarge', size: MAX_READ_BYTES + 1 },
      ]);
    });

    it('looks for a zero byte only near the start', () => {
      // Arrange
      const late = new Uint8Array(9000).fill(65);
      late[8500] = 0;

      // Act
      const binary = models.files.isBinary(late);

      // Assert
      expect(binary).toBe(false);
    });
  });

  describe('diffOf', () => {
    const text = (value: string) => ({ kind: 'text' as const, text: value, size: value.length });

    it.each([
      ['a changed file', text('a'), text('b'), { kind: 'text', before: 'a', after: 'b' }],
      ['a new file', undefined, text('b'), { kind: 'text', before: '', after: 'b' }],
      ['a deleted file', text('a'), undefined, { kind: 'text', before: 'a', after: '' }],
      ['an unchanged file', text('a'), text('a'), { kind: 'none' }],
      ['a binary file', { kind: 'binary' as const, size: 1 }, text('a'), { kind: 'binary' }],
      ['a binary file now', text('a'), { kind: 'binary' as const, size: 1 }, { kind: 'binary' }],
      ['a large file', text('a'), { kind: 'tooLarge' as const, size: 1 }, { kind: 'tooLarge' }],
      [
        'a file that was large',
        { kind: 'tooLarge' as const, size: 1 },
        undefined,
        { kind: 'tooLarge' },
      ],
    ])('compares %s', (_, before, after, expected) => {
      // Act
      const diff = models.files.diffOf(before, after);

      // Assert
      expect(diff).toEqual(expected);
    });
  });

  describe('parseStatus', () => {
    it('reads each change, a rename by its new name', () => {
      // Arrange
      const output = [
        ' M src/app.ts',
        'A  new.ts',
        ' D gone.ts',
        'R  renamed.ts',
        'old.ts',
        '?? notes.md',
        'MT both.ts',
        'UU conflict.ts',
        'C  copy.ts',
        'source.ts',
        'X  odd.ts',
        '',
      ].join('\0');

      // Act
      const changes = models.files.parseStatus(output);

      // Assert
      expect(changes).toEqual([
        { path: 'src/app.ts', change: 'modified' },
        { path: 'new.ts', change: 'added' },
        { path: 'gone.ts', change: 'deleted' },
        { path: 'renamed.ts', change: 'renamed', from: 'old.ts' },
        { path: 'notes.md', change: 'untracked' },
        { path: 'both.ts', change: 'modified' },
        { path: 'conflict.ts', change: 'modified' },
        { path: 'copy.ts', change: 'added', from: 'source.ts' },
        { path: 'odd.ts', change: 'modified' },
      ]);
    });
  });

  describe('parseNameStatus', () => {
    it('reads each file as new, changed or deleted', () => {
      // Arrange
      const output = [
        'M',
        'src/app.ts',
        'A',
        'new.ts',
        'D',
        'gone.ts',
        'R100',
        'old.ts',
        'moved.ts',
        'T',
        'link',
        'C75',
        'a',
        'b',
        'M',
        '',
      ].join('\0');

      // Act
      const artifacts = models.files.parseNameStatus(output);

      // Assert
      expect(artifacts).toEqual([
        { path: 'src/app.ts', change: 'changed' },
        { path: 'new.ts', change: 'new' },
        { path: 'gone.ts', change: 'deleted' },
        { path: 'moved.ts', change: 'new' },
        { path: 'link', change: 'changed' },
        { path: 'b', change: 'new' },
      ]);
    });
  });
});
