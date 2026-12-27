import { homedir } from 'node:os';
import { join } from 'node:path';

import { StartupOptions } from './StartupOptions';

const DEFAULTS = {
  port: 4517,
  host: '127.0.0.1',
  open: true,
  dev: false,
  help: false,
  remoteEvents: false,
  dataDir: join(homedir(), '.cubo'),
};

const none = () => false;

describe('StartupOptions#parse', () => {
  it('uses safe defaults', () => {
    // Act
    const options = new StartupOptions(none).parse([], {});

    // Assert
    expect(options).toEqual(DEFAULTS);
  });

  it('reads the flags', () => {
    // Act
    const options = new StartupOptions(none).parse(
      ['--port', '5000', '--host', '0.0.0.0', '--no-open', '--dev', '-h'],
      {},
    );

    // Assert
    expect(options).toEqual({
      ...DEFAULTS,
      port: 5000,
      host: '0.0.0.0',
      open: false,
      dev: true,
      help: true,
    });
  });

  it('switches remote event senders on beside remote access', () => {
    // Act
    const options = new StartupOptions(none).parse(['--host', '0.0.0.0', '--remote-events'], {});

    // Assert
    expect(options).toEqual({ ...DEFAULTS, host: '0.0.0.0', remoteEvents: true });
  });

  it.each([[[]], [['--host', 'localhost']], [['--host', '::1']]])(
    'refuses remote event senders when the office listens only on this computer (%j)',
    (host) => {
      // Act
      const options = new StartupOptions(none).parse([...host, '--remote-events'], {});

      // Assert
      expect(options).toEqual({
        message: '--remote-events needs --host with an address other than this computer’s.',
      });
    },
  );

  it('reads the port and data folder from the environment', () => {
    // Act
    const options = new StartupOptions(none).parse([], {
      CUBO_PORT: '6000',
      CUBO_HOME: '/data/office',
    });

    // Assert
    expect(options).toEqual({ ...DEFAULTS, port: 6000, dataDir: '/data/office' });
  });

  it('still reads the port and data folder from the old environment names', () => {
    // Act
    const options = new StartupOptions(none).parse([], {
      XP_OFFICE_PORT: '6000',
      XP_OFFICE_HOME: '/data/office',
    });

    // Assert
    expect(options).toEqual({ ...DEFAULTS, port: 6000, dataDir: '/data/office' });
  });

  it('keeps the old data folder when only it is there', () => {
    // Arrange
    const was = join(homedir(), '.xp-office');

    // Act
    const options = new StartupOptions((path) => path === was).parse([], {});

    // Assert
    expect(options).toEqual({ ...DEFAULTS, dataDir: was });
  });

  it('uses the brand folder when both are there', () => {
    // Act
    const options = new StartupOptions(() => true).parse([], {});

    // Assert
    expect(options).toEqual(DEFAULTS);
  });

  it.each([['abc'], ['0'], ['70000'], ['1.5']])('refuses the port %s', (port) => {
    // Act
    const options = new StartupOptions(none).parse(['--port', port], {});

    // Assert
    expect(options).toEqual({ message: `${port} is not a valid port.` });
  });

  it('refuses unknown flags', () => {
    // Act
    const options = new StartupOptions(none).parse(['--fly'], {});

    // Assert
    expect(options).toEqual({ message: expect.stringContaining("Unknown option '--fly'") });
  });
});

describe('StartupOptions#allowsRemoteAccess', () => {
  it.each([
    ['127.0.0.1', false],
    ['localhost', false],
    ['::1', false],
    ['0.0.0.0', true],
    ['192.168.1.10', true],
  ])('for host %s is %s', (host, expected) => {
    // Act
    const remote = new StartupOptions(none).allowsRemoteAccess({ ...DEFAULTS, host });

    // Assert
    expect(remote).toBe(expected);
  });
});

describe('StartupOptions.USAGE', () => {
  it('names every flag and the data folder', () => {
    // Act
    const usage = StartupOptions.USAGE;

    // Assert
    expect(usage).toContain('--port <number>   Port to listen on (default 4517)');
    expect(usage).toContain('Data lives in ~/.cubo (set CUBO_HOME to change it).');
  });
});
