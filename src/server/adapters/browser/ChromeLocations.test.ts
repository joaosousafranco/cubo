import { delimiter, join } from 'node:path';

import { chromeCandidates, findChrome } from './ChromeLocations';

describe('ChromeLocations', () => {
  it('looks for Chrome, Chromium and Edge on the PATH on Linux, the chosen one first', () => {
    // Act
    const candidates = chromeCandidates('linux', {
      PATH: ['/usr/bin', '/snap/bin'].join(delimiter),
      CUBO_CHROME: '/opt/c',
    });

    // Assert
    expect([candidates[0], candidates[1], candidates.length]).toEqual([
      '/opt/c',
      join('/usr/bin', 'google-chrome'),
      11,
    ]);
  });

  it('still reads the chosen Chrome from the old environment name', () => {
    // Act
    const candidates = chromeCandidates('linux', { PATH: '/usr/bin', XP_OFFICE_CHROME: '/opt/old' });

    // Assert
    expect(candidates[0]).toBe('/opt/old');
  });

  it('looks in the applications folder on macOS', () => {
    // Act
    const candidates = chromeCandidates('darwin', {});

    // Assert
    expect(candidates[0]).toBe('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  });

  it('looks in the program folders on Windows', () => {
    // Act
    const candidates = chromeCandidates('win32', { PROGRAMFILES: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Local' });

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
    const env = { PATH: '/usr/bin' };

    // Act
    const found = [findChrome('linux', env, (path) => path.endsWith('chromium')), findChrome('linux', {}, () => true)];

    // Assert
    expect(found).toEqual([join('/usr/bin', 'chromium'), undefined]);
  });
});
