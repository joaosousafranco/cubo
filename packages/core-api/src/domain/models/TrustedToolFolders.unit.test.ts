import { TRUSTED_TOOL_ROOTS, TrustedToolFolders } from './TrustedToolFolders';

const folders = new TrustedToolFolders();

describe('TrustedToolFolders', () => {
  describe('roots', () => {
    it('gives macOS its install folders', () => {
      // Arrange / Act
      const roots = folders.roots('darwin', {});

      // Assert
      expect(roots).toEqual([
        '/usr/bin',
        '/bin',
        '/usr/sbin',
        '/sbin',
        '/usr/local/bin',
        '/usr/local/Cellar',
        '/opt/homebrew',
        '/Library/Apple',
        '/Applications',
      ]);
    });

    it.each<NodeJS.Platform>(['linux', 'freebsd'])(
      'gives %s the Linux install folders',
      (platform) => {
        // Arrange / Act
        const roots = folders.roots(platform, {});

        // Assert
        expect(roots).toEqual([
          '/usr/bin',
          '/bin',
          '/usr/sbin',
          '/sbin',
          '/usr/local/bin',
          '/snap/bin',
          '/usr/lib',
          '/opt',
        ]);
      },
    );

    it('gives Windows its folders from the environment, whatever the case of a variable’s name', () => {
      // Arrange
      const env = {
        ProgramFiles: 'C:\\Program Files',
        'ProgramFiles(x86)': 'C:\\Program Files (x86)',
        SYSTEMROOT: 'C:\\Windows',
        LocalAppData: 'C:\\Users\\Ana\\AppData\\Local',
      };

      // Act
      const roots = folders.roots('win32', env);

      // Assert
      expect(roots).toEqual([
        'C:\\Program Files',
        'C:\\Program Files (x86)',
        'C:\\Windows\\System32',
        'C:\\Users\\Ana\\AppData\\Local\\Microsoft\\WinGet\\Links',
        'C:\\Users\\Ana\\AppData\\Local\\Microsoft\\WindowsApps',
      ]);
    });

    it('leaves out a Windows folder whose variable is not set, and guesses none', () => {
      // Arrange / Act
      const roots = folders.roots('win32', { ProgramFiles: 'C:\\Program Files' });

      // Assert
      expect(roots).toEqual(['C:\\Program Files']);
    });

    it('keeps every system’s list in the one constant', () => {
      // Assert
      expect(Object.keys(TRUSTED_TOOL_ROOTS).sort()).toEqual(['darwin', 'linux', 'win32']);
    });
  });

  describe('trusts', () => {
    const linux = folders.roots('linux', {});

    it('trusts a path inside a trusted folder, at any depth', () => {
      // Arrange / Act
      const results = ['/usr/bin/jq', '/opt/tool/bin/jq'].map((path) =>
        folders.trusts('linux', path, linux, []),
      );

      // Assert
      expect(results).toEqual([true, true]);
    });

    it('does not trust a path outside the trusted folders, even one that only starts with a trusted name', () => {
      // Arrange / Act
      const results = ['/home/ana/bin/jq', '/usr/binx/jq', '/usr/bin/../../tmp/jq', '/usr/bin'].map(
        (path) => folders.trusts('linux', path, linux, []),
      );

      // Assert
      expect(results).toEqual([false, false, false, false]);
    });

    it('refuses a path in an office folder, even one under a trusted root', () => {
      // Arrange
      const office = ['/opt/cubo-data', '/opt/projects/shop'];

      // Act
      const results = ['/opt/cubo-data/tools/jq', '/opt/projects/shop/bin/jq', '/opt/other/jq'].map(
        (path) => folders.trusts('linux', path, linux, office),
      );

      // Assert
      expect(results).toEqual([false, false, true]);
    });

    it('tells a folder whose name starts with two dots from a step up: ..bin is inside, .. is not', () => {
      // Arrange / Act
      const results = [
        folders.trusts('linux', '/usr/bin/..bin/jq', linux, []),
        folders.trusts('linux', '/opt/..cubo/jq', linux, ['/opt/..cubo']),
        folders.trusts('linux', '/opt/..cubo/jq', linux, ['/opt/cubo']),
        folders.trusts('win32', 'C:\\Program Files\\..git\\git.exe', ['C:\\Program Files'], []),
      ];

      // Assert
      expect(results).toEqual([true, false, true, true]);
    });

    it('compares Windows paths without regard to case and with their own separators', () => {
      // Arrange
      const roots = ['C:\\Program Files'];

      // Act
      const results = [
        folders.trusts('win32', 'c:\\program files\\Git\\cmd\\git.exe', roots, []),
        folders.trusts('win32', 'C:\\Users\\Ana\\git.exe', roots, []),
        folders.trusts('win32', 'C:\\Program Files\\Git\\git.exe', roots, [
          'c:\\PROGRAM FILES\\git',
        ]),
      ];

      // Assert
      expect(results).toEqual([true, false, false]);
    });

    it('compares macOS paths without regard to case, and Linux paths with it', () => {
      // Arrange / Act
      const mac = folders.trusts('darwin', '/applications/Tool.app/tool', ['/Applications'], []);
      const other = folders.trusts('linux', '/applications/tool', ['/Applications'], []);

      // Assert
      expect(mac).toBe(true);
      expect(other).toBe(false);
    });
  });
});
