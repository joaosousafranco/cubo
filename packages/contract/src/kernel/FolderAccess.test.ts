import { FolderAccess, MAX_LISTED_PATHS } from './FolderAccess';

describe('FolderAccess', () => {
  const folderAccess = new FolderAccess();
  describe('accessSystemOf', () => {
    it('tells Windows, macOS, and every other system as Linux', () => {
      // Act
      const systems = ['win32', 'darwin', 'linux', 'freebsd'].map((platform) =>
        folderAccess.accessSystemOf(platform),
      );

      // Assert
      expect(systems).toEqual(['windows', 'mac', 'linux', 'linux']);
    });
  });

  describe('shellQuoted', () => {
    it('quotes a path so the shell expands nothing in it, and escapes its quotes', () => {
      // Act
      const quoted = folderAccess.shellQuoted('/home/ana/it\'s "$HOME"/`id`/!!/back\\slash');

      // Assert
      expect(quoted).toBe("'/home/ana/it'\\''s \"$HOME\"/`id`/!!/back\\slash'");
    });
  });

  describe('accessFixFor', () => {
    it('gives the person ownership and their own access to every path on Linux and macOS, and nothing to type on Windows', () => {
      // Act
      const linux = folderAccess.accessFixFor('linux', ['/srv/notes/a b', '/srv/notes/c']);
      const mac = folderAccess.accessFixFor('mac', ['/Users/ana/notes']);
      const windows = folderAccess.accessFixFor('windows', ['C:\\notes']);
      const none = folderAccess.accessFixFor('linux', []);
      const bent = folderAccess.accessFixFor('linux', ['/srv/notes/ok', '/srv/notes/x\nrm -rf ~']);

      // Assert
      expect([linux, mac, windows, none, bent]).toEqual([
        `sudo chown -R "$USER" '/srv/notes/a b' '/srv/notes/c' && sudo chmod -R u+rwX '/srv/notes/a b' '/srv/notes/c'`,
        `sudo chown -R "$USER" '/Users/ana/notes' && sudo chmod -R u+rwX '/Users/ana/notes'`,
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
        folderAccess.makeFolderFixFor('linux', "/srv/it's.worktrees"),
        folderAccess.makeFolderFixFor('windows', 'C:\\srv'),
        folderAccess.makeFolderFixFor('mac', '/srv/x\ny'),
      ];

      // Assert
      expect(fixes).toEqual([
        `sudo mkdir -p '/srv/it'\\''s.worktrees' && sudo chown -R "$USER" '/srv/it'\\''s.worktrees' && sudo chmod -R u+rwX '/srv/it'\\''s.worktrees'`,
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
        folderAccess.accessFixFor('linux', [path]),
        folderAccess.accessFixFor('mac', ['/srv/ok', path]),
        folderAccess.makeFolderFixFor('linux', path),
      ];

      // Assert
      expect(fixes).toEqual([undefined, undefined, undefined]);
    });

    it('keeps the fix for the space, the first character after the control ones', () => {
      // Act
      const fix = folderAccess.accessFixFor('linux', ['/srv/a b']);

      // Assert
      expect(fix).toBe(`sudo chown -R "$USER" '/srv/a b' && sudo chmod -R u+rwX '/srv/a b'`);
    });

    it('lists exactly the limit of paths without counting any more, and the fix names each of them', () => {
      // Arrange
      const refused = Array.from({ length: MAX_LISTED_PATHS }, (_, index) => `/srv/${index}`);

      // Act
      const question = folderAccess.folderAccessQuestion('/srv', refused, 'linux');

      // Assert
      expect({ listed: question.paths.length, more: question.more, fix: question.fix }).toEqual({
        listed: MAX_LISTED_PATHS,
        more: 0,
        fix: folderAccess.accessFixFor('linux', refused),
      });
    });

    it.each([25, 300])(
      'lists 20 of %i refused paths and gives a fix for every one: their folder inside the floor',
      (count) => {
        // Arrange
        const refused = Array.from({ length: count }, (_, index) => `/srv/notes/cache/${index}`);

        // Act
        const question = folderAccess.folderAccessQuestion('/srv/notes', refused, 'mac');

        // Assert
        expect({ listed: question.paths, more: question.more, fix: question.fix }).toEqual({
          listed: refused.slice(0, MAX_LISTED_PATHS),
          more: count - MAX_LISTED_PATHS,
          fix: folderAccess.accessFixFor('mac', ['/srv/notes/cache']),
        });
      },
    );

    it('gives no fix naming a bent path, but one for the folder that holds it past the limit', () => {
      // Arrange
      const clean = Array.from({ length: MAX_LISTED_PATHS }, (_, index) => `/srv/${index}`);

      // Act
      const bentListed = folderAccess.folderAccessQuestion(
        '/srv',
        ['/srv/a\nb', ...clean.slice(1)],
        'linux',
      );
      const bentPast = folderAccess.folderAccessQuestion('/srv', [...clean, '/srv/a\nb'], 'linux');

      // Assert
      expect({ listed: bentListed.fix, past: bentPast.fix, more: bentPast.more }).toEqual({
        listed: undefined,
        past: folderAccess.accessFixFor('linux', ['/srv']),
        more: 1,
      });
    });

    it('gives none of the fixes on Windows, whatever it is asked to write', () => {
      // Act
      const question = folderAccess.folderAccessQuestion('C:\\srv', ['C:\\srv\\a'], 'windows', {
        need: 'write',
        fix: undefined,
      });

      // Assert
      expect(question.fix).toBeUndefined();
    });
  });

  describe('folderAccessQuestion', () => {
    it('lists the first paths once each, counts the rest and gives the fix for all of them', () => {
      // Arrange
      const refused = Array.from(
        { length: MAX_LISTED_PATHS + 3 },
        (_, index) => `/srv/notes/${index}`,
      );

      // Act
      const question = folderAccess.folderAccessQuestion(
        '/srv/notes',
        [...refused, '/srv/notes/0'],
        'linux',
      );

      // Assert
      expect(question).toEqual({
        folder: '/srv/notes',
        paths: refused.slice(0, MAX_LISTED_PATHS),
        more: 3,
        system: 'linux',
        fix: `sudo chown -R "$USER" '/srv/notes' && sudo chmod -R u+rwX '/srv/notes'`,
        shared: '/srv/notes',
      });
    });

    it('names no shared folder while the fix names each refused path', () => {
      // Act
      const question = folderAccess.folderAccessQuestion(
        '/srv/notes',
        ['/srv/notes/a', '/srv/notes/b'],
        'linux',
      );

      // Assert
      expect(question).toEqual({
        folder: '/srv/notes',
        paths: ['/srv/notes/a', '/srv/notes/b'],
        more: 0,
        system: 'linux',
        fix: `sudo chown -R "$USER" '/srv/notes/a' '/srv/notes/b' && sudo chmod -R u+rwX '/srv/notes/a' '/srv/notes/b'`,
      });
    });

    it('names no shared folder on Windows, which has no command', () => {
      // Arrange
      const refused = Array.from(
        { length: MAX_LISTED_PATHS + 1 },
        (_, index) => `C:\\notes\\${index}`,
      );

      // Act
      const question = folderAccess.folderAccessQuestion('C:\\notes', refused, 'windows');

      // Assert
      expect(question).not.toHaveProperty('shared');
    });

    it('asks for a folder to write in with the fix it is given', () => {
      // Act
      const question = folderAccess.folderAccessQuestion('/srv', ['/srv'], 'linux', {
        need: 'write',
        fix: 'sudo mkdir …',
      });
      const none = folderAccess.folderAccessQuestion('C:\\srv', ['C:\\srv'], 'windows', {
        need: 'write',
      });

      // Assert
      expect({ question, none }).toEqual({
        question: {
          folder: '/srv',
          need: 'write',
          paths: ['/srv'],
          more: 0,
          system: 'linux',
          fix: 'sudo mkdir …',
        },
        none: { folder: 'C:\\srv', need: 'write', paths: ['C:\\srv'], more: 0, system: 'windows' },
      });
    });

    it('has no command on Windows', () => {
      // Act
      const question = folderAccess.folderAccessQuestion('C:\\notes', ['C:\\notes\\a'], 'windows');

      // Assert
      expect(question).toEqual({
        folder: 'C:\\notes',
        paths: ['C:\\notes\\a'],
        more: 0,
        system: 'windows',
      });
    });
  });

  describe('pathOnDisk', () => {
    it('puts a path of the folder after the folder, with the separator the folder uses', () => {
      // Act
      const paths = [
        folderAccess.pathOnDisk('/srv/notes', 'docs/a.md'),
        folderAccess.pathOnDisk('/srv/notes/', 'a.md'),
        folderAccess.pathOnDisk('/', 'a.md'),
        folderAccess.pathOnDisk('C:\\notes\\', 'docs/a.md'),
      ];

      // Assert
      expect(paths).toEqual([
        '/srv/notes/docs/a.md',
        '/srv/notes/a.md',
        '/a.md',
        'C:\\notes\\docs\\a.md',
      ]);
    });
  });

  describe('fixPathsFor', () => {
    it('keeps each refused path once, and none inside another, which the recursive fix already covers', () => {
      // Act
      const paths = folderAccess.fixPathsFor('/srv/notes', [
        '/srv/notes/a',
        '/srv/notes/a/b',
        '/srv/notes/ab',
        '/srv/notes/a',
      ]);

      // Assert
      expect(paths).toEqual({ paths: ['/srv/notes/a', '/srv/notes/ab'] });
    });

    it('takes the folder the paths share past the limit, and never one above the floor', () => {
      // Arrange
      const deep = Array.from({ length: 21 }, (_, index) => `/srv/notes/x/y/${index}`);
      const spread = Array.from({ length: 21 }, (_, index) => `/srv/notes/${index}/z`);

      // Act
      const shared = folderAccess.fixPathsFor('/srv/notes/', deep);
      const floor = folderAccess.fixPathsFor('/srv/notes', spread);
      const atRoot = folderAccess.fixPathsFor('/', [...spread, '/etc/x']);

      // Assert
      expect({ shared, floor, atRoot }).toEqual({
        shared: { paths: ['/srv/notes/x/y'], shared: '/srv/notes/x/y' },
        floor: { paths: ['/srv/notes'], shared: '/srv/notes' },
        atRoot: { paths: ['/'], shared: '/' },
      });
    });

    it('gives none for a path outside the floor or none at all', () => {
      // Act
      const outside = folderAccess.fixPathsFor('/srv/notes', ['/srv/notes/a', '/srv/notesx/b']);
      const none = folderAccess.fixPathsFor('/srv/notes', []);

      // Assert
      expect({ outside, none }).toEqual({ outside: { paths: [] }, none: { paths: [] } });
    });

    it('takes the floor itself when it is the refused path', () => {
      // Act
      const paths = folderAccess.fixPathsFor('/srv/notes', ['/srv/notes', '/srv/notes/a']);

      // Assert
      expect(paths).toEqual({ paths: ['/srv/notes'] });
    });
  });
});
