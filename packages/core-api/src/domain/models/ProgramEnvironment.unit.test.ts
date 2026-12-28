import { ProgramEnvironment } from './ProgramEnvironment';

const HOSTILE = {
  DYLD_INSERT_LIBRARIES: '/tmp/evil.dylib',
  DYLD_LIBRARY_PATH: '/tmp',
  LD_PRELOAD: '/tmp/evil.so',
  LD_LIBRARY_PATH: '/tmp',
  NODE_OPTIONS: '--require /tmp/evil.js',
  BASH_ENV: '/tmp/evil.sh',
  ENV: '/tmp/evil.sh',
  HOMEBREW_GITHUB_API_TOKEN: 'secret-token',
  HOMEBREW_BREW_GIT_REMOTE: 'https://example.invalid/brew.git',
  HTTPS_PROXY: 'http://proxy.invalid',
  https_proxy: 'http://proxy.invalid',
  NODE_EXTRA_CA_CERTS: '/tmp/ca.pem',
  SSL_CERT_FILE: '/tmp/ca.pem',
  GITHUB_TOKEN: 'secret-token',
};

describe('ProgramEnvironment', () => {
  const environment = new ProgramEnvironment();

  describe('forSystemProgram', () => {
    it('passes none of the variables that change what a program loads, trusts or reaches', () => {
      // Arrange
      const env = { ...HOSTILE, HOME: '/home/ada', PATH: '/home/ada/task/bin:/usr/bin' };

      // Act
      const passed = environment.forSystemProgram(env, 'darwin');

      // Assert
      expect(Object.keys(passed).sort()).toEqual([
        'DEBIAN_FRONTEND',
        'HOME',
        'HOMEBREW_NO_AUTOREMOVE',
        'HOMEBREW_NO_AUTO_UPDATE',
        'HOMEBREW_NO_INSTALL_CLEANUP',
        'HOMEBREW_NO_INSTALL_UPGRADE',
        'LANG',
        'PATH',
      ]);
    });

    it('sets PATH to the fixed system folders, never the office’s own', () => {
      // Act
      const mac = environment.forSystemProgram({ PATH: '/home/ada/task/bin' }, 'darwin');
      const linux = environment.forSystemProgram({ PATH: '/home/ada/task/bin' }, 'linux');

      // Assert
      expect(mac.PATH).toBe('/usr/bin:/bin:/usr/sbin:/sbin');
      expect(linux.PATH).toBe('/usr/bin:/bin:/usr/sbin:/sbin');
    });

    it('sets the manager’s non-interactive switches and LANG=C, and keeps the home and temp folders', () => {
      // Act
      const passed = environment.forSystemProgram(
        { HOME: '/home/ada', TMPDIR: '/var/tmp', LANG: 'pt_PT.UTF-8' },
        'linux',
      );

      // Assert
      expect(passed).toEqual({
        HOME: '/home/ada',
        TMPDIR: '/var/tmp',
        LANG: 'C',
        HOMEBREW_NO_AUTO_UPDATE: '1',
        HOMEBREW_NO_INSTALL_CLEANUP: '1',
        HOMEBREW_NO_AUTOREMOVE: '1',
        HOMEBREW_NO_INSTALL_UPGRADE: '1',
        DEBIAN_FRONTEND: 'noninteractive',
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      });
    });

    it('has Homebrew change nothing beyond the install: no cleanup of old versions and no removal of unused packages', () => {
      // Act
      const passed = environment.forSystemProgram({ HOME: '/Users/ada' }, 'darwin');

      // Assert
      expect(passed).toMatchObject({
        HOMEBREW_NO_INSTALL_CLEANUP: '1',
        HOMEBREW_NO_AUTOREMOVE: '1',
      });
    });

    it('has Homebrew leave an installed tool that is out of date as it is', () => {
      // Act
      const passed = environment.forSystemProgram({ HOME: '/Users/ada' }, 'darwin');

      // Assert
      expect(passed.HOMEBREW_NO_INSTALL_UPGRADE).toBe('1');
    });

    it('gives Windows the system folders as PATH and the variables its programs need, whatever their case', () => {
      // Arrange
      const env = {
        ...HOSTILE,
        SYSTEMROOT: 'C:\\Windows',
        LocalAppData: 'C:\\Users\\ada\\AppData\\Local',
        USERPROFILE: 'C:\\Users\\ada',
        Path: 'C:\\task\\bin',
      };

      // Act
      const passed = environment.forSystemProgram(env, 'win32');

      // Assert
      expect(passed).toEqual({
        SystemRoot: 'C:\\Windows',
        LOCALAPPDATA: 'C:\\Users\\ada\\AppData\\Local',
        USERPROFILE: 'C:\\Users\\ada',
        LANG: 'C',
        HOMEBREW_NO_AUTO_UPDATE: '1',
        HOMEBREW_NO_INSTALL_CLEANUP: '1',
        HOMEBREW_NO_AUTOREMOVE: '1',
        HOMEBREW_NO_INSTALL_UPGRADE: '1',
        DEBIAN_FRONTEND: 'noninteractive',
        PATH: 'C:\\Windows\\System32;C:\\Windows',
      });
    });

    it('falls back to C:\\Windows for the system folders when Windows gives no SystemRoot', () => {
      // Act
      const passed = environment.forSystemProgram({}, 'win32');

      // Assert
      expect(passed.PATH).toBe('C:\\Windows\\System32;C:\\Windows');
    });
  });

  describe('forTool', () => {
    it('passes the PATH and the extensions a tool needs to find its own helpers, and none of the hostile variables', () => {
      // Arrange
      const env = {
        ...HOSTILE,
        HOME: '/home/ada',
        PATH: '/opt/homebrew/bin:/usr/bin',
        PATHEXT: '.EXE',
      };

      // Act
      const passed = environment.forTool(env, 'linux');

      // Assert
      expect(passed).toEqual({ HOME: '/home/ada', LANG: 'C', PATH: '/opt/homebrew/bin:/usr/bin' });
    });

    it('passes a Windows PATH given as Path, with PATHEXT', () => {
      // Act
      const passed = environment.forTool(
        { Path: 'C:\\Windows\\System32', PathExt: '.EXE;.CMD', SystemRoot: 'C:\\Windows' },
        'win32',
      );

      // Assert
      expect(passed).toEqual({
        SystemRoot: 'C:\\Windows',
        PATHEXT: '.EXE;.CMD',
        LANG: 'C',
        PATH: 'C:\\Windows\\System32',
      });
    });

    it('gives no PATH when the office has none', () => {
      // Act
      const passed = environment.forTool({}, 'linux');

      // Assert
      expect(passed).toEqual({ LANG: 'C' });
    });
  });
});
