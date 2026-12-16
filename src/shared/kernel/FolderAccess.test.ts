import {
  accessFixFor,
  accessSystemOf,
  folderAccessQuestion,
  MAX_LISTED_PATHS,
  makeFolderFixFor,
  shellQuoted,
} from './FolderAccess';

describe('FolderAccess', () => {
  describe('accessSystemOf', () => {
    it('tells Windows, macOS, and every other system as Linux', () => {
      // Act
      const systems = ['win32', 'darwin', 'linux', 'freebsd'].map(accessSystemOf);

      // Assert
      expect(systems).toEqual(['windows', 'mac', 'linux', 'linux']);
    });
  });

  describe('shellQuoted', () => {
    it('quotes a path so the shell expands nothing in it, and escapes its quotes', () => {
      // Act
      const quoted = shellQuoted('/home/ana/it\'s "$HOME"/`id`/!!/back\\slash');

      // Assert
      expect(quoted).toBe("'/home/ana/it'\\''s \"$HOME\"/`id`/!!/back\\slash'");
    });
  });

  describe('accessFixFor', () => {
    it('gives the person ownership of every path on Linux and macOS, and nothing to type on Windows', () => {
      // Act
      const linux = accessFixFor('linux', ['/srv/notes/a b', '/srv/notes/c']);
      const mac = accessFixFor('mac', ['/Users/ana/notes']);
      const windows = accessFixFor('windows', ['C:\\notes']);
      const none = accessFixFor('linux', []);
      const bent = accessFixFor('linux', ['/srv/notes/ok', '/srv/notes/x\nrm -rf ~']);

      // Assert
      expect([linux, mac, windows, none, bent]).toEqual([
        `sudo chown -R "$USER" '/srv/notes/a b' '/srv/notes/c'`,
        `sudo chown -R "$USER" '/Users/ana/notes'`,
        undefined,
        undefined,
        undefined,
      ]);
    });
  });

  describe('makeFolderFixFor', () => {
    it('makes the folder and gives it to the person, except on Windows or for a bent path', () => {
      // Act
      const fixes = [
        makeFolderFixFor('linux', "/srv/it's.worktrees"),
        makeFolderFixFor('windows', 'C:\\srv'),
        makeFolderFixFor('mac', '/srv/x\ny'),
      ];

      // Assert
      expect(fixes).toEqual([
        `sudo mkdir -p '/srv/it'\\''s.worktrees' && sudo chown -R "$USER" '/srv/it'\\''s.worktrees'`,
        undefined,
        undefined,
      ]);
    });
  });

  describe('what a typed command must never hold', () => {
    it.each([
      ['a line break', '/srv/a\nb'],
      ['a carriage return', '/srv/a\rb'],
      ['a tab', '/srv/a\tb'],
      ['a NUL', '/srv/a\u0000b'],
      ['an escape', '/srv/a\u001bb'],
      ['the last control character', '/srv/a\u001fb'],
      ['a delete character', '/srv/a\u007fb'],
    ])('gives no fix for a path with %s, in either command', (_, path) => {
      // Act
      const fixes = [
        accessFixFor('linux', [path]),
        accessFixFor('mac', ['/srv/ok', path]),
        makeFolderFixFor('linux', path),
      ];

      // Assert
      expect(fixes).toEqual([undefined, undefined, undefined]);
    });

    it('keeps the fix for the space, the first character after the control ones', () => {
      // Act
      const fix = accessFixFor('linux', ['/srv/a b']);

      // Assert
      expect(fix).toBe(`sudo chown -R "$USER" '/srv/a b'`);
    });

    it('lists exactly the limit of paths without counting any more, and the fix covers only those listed', () => {
      // Arrange
      const refused = Array.from({ length: MAX_LISTED_PATHS }, (_, index) => `/srv/${index}`);

      // Act
      const question = folderAccessQuestion('/srv', refused, 'linux');

      // Assert
      expect({ listed: question.paths.length, more: question.more }).toEqual({ listed: MAX_LISTED_PATHS, more: 0 });
    });

    it('counts 300 refused paths as 20 listed and 280 more, and keeps the fix for the 20', () => {
      // Arrange
      const refused = Array.from({ length: 300 }, (_, index) => `/srv/${index}`);

      // Act
      const question = folderAccessQuestion('/srv', refused, 'mac');

      // Assert
      expect({ listed: question.paths, more: question.more, fix: question.fix }).toEqual({
        listed: refused.slice(0, 20),
        more: 280,
        fix: accessFixFor('mac', refused.slice(0, 20)),
      });
    });

    it('gives no fix when a listed path is bent, but not for one past the limit, which the fix never holds', () => {
      // Arrange
      const clean = Array.from({ length: MAX_LISTED_PATHS }, (_, index) => `/srv/${index}`);

      // Act
      const bentListed = folderAccessQuestion('/srv', ['/srv/a\nb', ...clean.slice(1)], 'linux');
      const bentPast = folderAccessQuestion('/srv', [...clean, '/srv/a\nb'], 'linux');

      // Assert
      expect({ listed: bentListed.fix, past: bentPast.fix, more: bentPast.more }).toEqual({
        listed: undefined,
        past: accessFixFor('linux', clean),
        more: 1,
      });
    });

    it('gives none of the fixes on Windows, whatever it is asked to write', () => {
      // Act
      const question = folderAccessQuestion('C:\\srv', ['C:\\srv\\a'], 'windows', { need: 'write', fix: undefined });

      // Assert
      expect(question.fix).toBeUndefined();
    });
  });

  describe('folderAccessQuestion', () => {
    it('lists the first paths once each, counts the rest and gives the fix for the listed ones', () => {
      // Arrange
      const refused = Array.from({ length: MAX_LISTED_PATHS + 3 }, (_, index) => `/srv/notes/${index}`);

      // Act
      const question = folderAccessQuestion('/srv/notes', [...refused, '/srv/notes/0'], 'linux');

      // Assert
      expect(question).toEqual({
        folder: '/srv/notes',
        paths: refused.slice(0, MAX_LISTED_PATHS),
        more: 3,
        system: 'linux',
        fix: `sudo chown -R "$USER" ${refused
          .slice(0, MAX_LISTED_PATHS)
          .map((path) => `'${path}'`)
          .join(' ')}`,
      });
    });

    it('asks for a folder to write in with the fix it is given', () => {
      // Act
      const question = folderAccessQuestion('/srv', ['/srv'], 'linux', { need: 'write', fix: 'sudo mkdir …' });
      const none = folderAccessQuestion('C:\\srv', ['C:\\srv'], 'windows', { need: 'write' });

      // Assert
      expect({ question, none }).toEqual({
        question: { folder: '/srv', need: 'write', paths: ['/srv'], more: 0, system: 'linux', fix: 'sudo mkdir …' },
        none: { folder: 'C:\\srv', need: 'write', paths: ['C:\\srv'], more: 0, system: 'windows' },
      });
    });

    it('has no command on Windows', () => {
      // Act
      const question = folderAccessQuestion('C:\\notes', ['C:\\notes\\a'], 'windows');

      // Assert
      expect(question).toEqual({ folder: 'C:\\notes', paths: ['C:\\notes\\a'], more: 0, system: 'windows' });
    });
  });
});
