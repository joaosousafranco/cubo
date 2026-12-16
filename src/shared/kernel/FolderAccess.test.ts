import { accessFixFor, accessSystemOf, folderAccessQuestion, MAX_LISTED_PATHS, shellQuoted } from './FolderAccess';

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

    it('has no command on Windows', () => {
      // Act
      const question = folderAccessQuestion('C:\\notes', ['C:\\notes\\a'], 'windows');

      // Assert
      expect(question).toEqual({ folder: 'C:\\notes', paths: ['C:\\notes\\a'], more: 0, system: 'windows' });
    });
  });
});
