import { delimiter, join } from 'node:path';

import { ChromeLocations } from './ChromeLocations';

type Environment = Readonly<Record<string, string | undefined>>;

/** Chrome's places on a given system, with a given environment, where only some paths exist. */
function locationsOn(
  platform: NodeJS.Platform,
  environment: Environment,
  exists: (path: string) => boolean = () => false,
): ChromeLocations {
  class SomeComputer extends ChromeLocations {
    protected override readonly platform = platform;
    protected override readonly environment = environment;

    protected override exists(path: string): boolean {
      return exists(path);
    }
  }
  return new SomeComputer();
}

describe('ChromeLocations', () => {
  describe('happy path', () => {
    it('looks for Chrome, Chromium and Edge on the PATH on Linux, the chosen one first', () => {
      // Arrange
      const locations = locationsOn('linux', {
        PATH: ['/usr/bin', '/snap/bin'].join(delimiter),
        CUBO_CHROME: '/opt/c',
      });

      // Act
      const candidates = locations.candidates();

      // Assert
      expect([candidates[0], candidates[1], candidates.length]).toEqual([
        '/opt/c',
        join('/usr/bin', 'google-chrome'),
        11,
      ]);
    });

    it('still reads the chosen Chrome from the old environment name', () => {
      // Act
      const candidates = locationsOn('linux', {
        PATH: '/usr/bin',
        XP_OFFICE_CHROME: '/opt/old',
      }).candidates();

      // Assert
      expect(candidates[0]).toBe('/opt/old');
    });

    it('looks in the applications folder on macOS', () => {
      // Act
      const candidates = locationsOn('darwin', {}).candidates();

      // Assert
      expect(candidates[0]).toBe('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    });

    it('looks in the program folders on Windows', () => {
      // Act
      const candidates = locationsOn('win32', {
        PROGRAMFILES: 'C:\\Program Files',
        LOCALAPPDATA: 'C:\\Local',
      }).candidates();

      // Assert
      expect(candidates).toEqual([
        join('C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        join('C:\\Local', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        join('C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        join('C:\\Local', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      ]);
    });

    it('finds the first that exists, or none', () => {
      // Arrange
      const some = locationsOn('linux', { PATH: '/usr/bin' }, (path) => path.endsWith('chromium'));
      const none = locationsOn('linux', {}, () => true);

      // Act
      const found = [some.find(), none.find()];

      // Assert
      expect(found).toEqual([join('/usr/bin', 'chromium'), undefined]);
    });

    it('looks on this computer by default', () => {
      // Act
      const found = new ChromeLocations().find();

      // Assert
      expect(found === undefined || typeof found === 'string').toBe(true);
    });
  });
});
