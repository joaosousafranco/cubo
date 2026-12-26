import { SystemPrograms } from './SystemPrograms';

describe('SystemPrograms', () => {
  const programs = new SystemPrograms();

  describe('places', () => {
    it('gives brew its two macOS places and its one Linux place, and the Linux ones nothing on Windows', () => {
      // Act
      const mac = programs.places('brew', 'darwin', {});
      const linux = programs.places('brew', 'linux', {});
      const windows = programs.places('brew', 'win32', {});

      // Assert
      expect(mac).toEqual(['/opt/homebrew/bin/brew', '/usr/local/bin/brew']);
      expect(linux).toEqual(['/home/linuxbrew/.linuxbrew/bin/brew']);
      expect(windows).toEqual([]);
    });

    it('gives the Debian helpers only /usr/bin, and nothing on macOS or Windows', () => {
      // Act
      const places = ['pkexec', 'apt-get', 'apt-cache', 'dpkg-query'].map((name) =>
        programs.places(name, 'linux', {}),
      );
      const elsewhere = [
        programs.places('apt-get', 'darwin', {}),
        programs.places('apt-get', 'win32', {}),
      ];

      // Assert
      expect(places).toEqual([
        ['/usr/bin/pkexec'],
        ['/usr/bin/apt-get'],
        ['/usr/bin/apt-cache'],
        ['/usr/bin/dpkg-query'],
      ]);
      expect(elsewhere).toEqual([[], []]);
    });

    it('gives the macOS helpers /usr/bin or /usr/sbin', () => {
      // Act
      const places = ['hdiutil', 'codesign', 'spctl', 'pkgutil'].map((name) =>
        programs.places(name, 'darwin', {}),
      );

      // Assert
      expect(places).toEqual([
        ['/usr/bin/hdiutil', '/usr/sbin/hdiutil'],
        ['/usr/bin/codesign', '/usr/sbin/codesign'],
        ['/usr/bin/spctl', '/usr/sbin/spctl'],
        ['/usr/bin/pkgutil', '/usr/sbin/pkgutil'],
      ]);
    });

    it('gives the Windows helpers their place under the system folder, and winget its place in the user’s WindowsApps', () => {
      // Arrange
      const env = { SystemRoot: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\ada\\AppData\\Local' };

      // Act
      const places = ['msiexec', 'reg', 'powershell', 'winget'].map((name) =>
        programs.places(name, 'win32', env),
      );

      // Assert
      expect(places).toEqual([
        ['C:\\Windows\\System32\\msiexec.exe'],
        ['C:\\Windows\\System32\\reg.exe'],
        ['C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'],
        ['C:\\Users\\ada\\AppData\\Local\\Microsoft\\WindowsApps\\winget.exe'],
      ]);
    });

    it('reads Windows variables whatever their case, and falls back to C:\\Windows without SystemRoot', () => {
      // Act
      const named = programs.places('reg', 'win32', { SYSTEMROOT: 'D:\\Win' });
      const unnamed = programs.places('reg', 'win32', {});

      // Assert
      expect(named).toEqual(['D:\\Win\\System32\\reg.exe']);
      expect(unnamed).toEqual(['C:\\Windows\\System32\\reg.exe']);
    });

    it('gives winget no place without a LOCALAPPDATA', () => {
      // Act
      const places = programs.places('winget', 'win32', { SystemRoot: 'C:\\Windows' });

      // Assert
      expect(places).toEqual([]);
    });

    it('gives a program that is not on the table no place', () => {
      // Act
      const places = programs.places('curl', 'linux', {});

      // Assert
      expect(places).toEqual([]);
    });
  });

  describe('locate', () => {
    it('chooses /usr/bin/pkexec even when a fake pkexec comes first on the PATH', async () => {
      // Arrange
      const env = { PATH: '/home/ada/task/bin:/usr/bin' };
      const there = new Set(['/home/ada/task/bin/pkexec', '/usr/bin/pkexec']);

      // Act
      const found = await programs.locate('pkexec', 'linux', env, async (path) => there.has(path));

      // Assert
      expect(found).toBe('/usr/bin/pkexec');
    });

    it('chooses the first place of the table that is a file', async () => {
      // Arrange
      const there = new Set(['/usr/local/bin/brew']);

      // Act
      const found = await programs.locate('brew', 'darwin', {}, async (path) => there.has(path));

      // Assert
      expect(found).toBe('/usr/local/bin/brew');
    });

    it('says "can’t be run here" for a brew that is only in a task folder or a node_modules', async () => {
      // Arrange
      const there = new Set(['/home/ada/task/brew', '/home/ada/app/node_modules/.bin/brew']);

      // Act
      const found = await programs.locate('brew', 'linux', {}, async (path) => there.has(path));

      // Assert
      expect(found).toBeUndefined();
    });
  });
});
