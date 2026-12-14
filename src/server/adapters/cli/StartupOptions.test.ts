import { homedir } from 'node:os';
import { join } from 'node:path';

import { allowsRemoteAccess, parseStartupOptions } from './StartupOptions';

const DEFAULTS = {
  port: 4517,
  host: '127.0.0.1',
  open: true,
  dev: false,
  help: false,
  dataDir: join(homedir(), '.cubo'),
};

const none = () => false;

describe('parseStartupOptions', () => {
  it('uses safe defaults', () => {
    // Act
    const options = parseStartupOptions([], {}, none);

    // Assert
    expect(options).toEqual(DEFAULTS);
  });

  it('reads the flags', () => {
    // Act
    const options = parseStartupOptions(['--port', '5000', '--host', '0.0.0.0', '--no-open', '--dev', '-h'], {}, none);

    // Assert
    expect(options).toEqual({ ...DEFAULTS, port: 5000, host: '0.0.0.0', open: false, dev: true, help: true });
  });

  it('reads the port and data folder from the environment', () => {
    // Act
    const options = parseStartupOptions([], { CUBO_PORT: '6000', CUBO_HOME: '/data/office' }, none);

    // Assert
    expect(options).toEqual({ ...DEFAULTS, port: 6000, dataDir: '/data/office' });
  });

  it('still reads the port and data folder from the old environment names', () => {
    // Act
    const options = parseStartupOptions([], { XP_OFFICE_PORT: '6000', XP_OFFICE_HOME: '/data/office' }, none);

    // Assert
    expect(options).toEqual({ ...DEFAULTS, port: 6000, dataDir: '/data/office' });
  });

  it('keeps the old data folder when only it is there', () => {
    // Arrange
    const was = join(homedir(), '.xp-office');

    // Act
    const options = parseStartupOptions([], {}, (path) => path === was);

    // Assert
    expect(options).toEqual({ ...DEFAULTS, dataDir: was });
  });

  it('uses the brand folder when both are there', () => {
    // Act
    const options = parseStartupOptions([], {}, () => true);

    // Assert
    expect(options).toEqual(DEFAULTS);
  });

  it.each([['abc'], ['0'], ['70000'], ['1.5']])('refuses the port %s', (port) => {
    // Act
    const options = parseStartupOptions(['--port', port], {}, none);

    // Assert
    expect(options).toEqual({ message: `${port} is not a valid port.` });
  });

  it('refuses unknown flags', () => {
    // Act
    const options = parseStartupOptions(['--fly'], {}, none);

    // Assert
    expect(options).toEqual({ message: expect.stringContaining("Unknown option '--fly'") });
  });
});

describe('allowsRemoteAccess', () => {
  it.each([
    ['127.0.0.1', false],
    ['localhost', false],
    ['::1', false],
    ['0.0.0.0', true],
    ['192.168.1.10', true],
  ])('for host %s is %s', (host, expected) => {
    // Act
    const remote = allowsRemoteAccess({ ...DEFAULTS, host });

    // Assert
    expect(remote).toBe(expected);
  });
});
