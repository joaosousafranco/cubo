import type { StartupSettings } from './models/StartupSettings';
import { StartupEnvironment } from './StartupEnvironment';

const SETTINGS: StartupSettings = {
  port: 4517,
  host: '127.0.0.1',
  open: true,
  dev: false,
  help: false,
  remoteEvents: false,
  dataDir: '/home/rita/.cubo',
};

describe('StartupEnvironment', () => {
  describe('#of', () => {
    describe('happy path', () => {
      it('writes the configuration of an office started on this computer', () => {
        // Act
        const env = new StartupEnvironment().of(SETTINGS);

        // Assert
        expect(env).toEqual({
          APP_PORT: '4517',
          CORS_ORIGIN: 'http://127.0.0.1:4517',
          JSON_BODY_LIMIT: '80mb',
          LOG_LEVELS: 'warn,error,fatal',
          CUBO_DATA_DIR: '/home/rita/.cubo',
          CUBO_HOST: '127.0.0.1',
          CUBO_DEV: 'false',
          CUBO_OPEN: 'true',
          CUBO_REMOTE_EVENTS: 'false',
        });
      });

      it('allows the console Vite serves, on the next port, in development', () => {
        // Act
        const env = new StartupEnvironment().of({ ...SETTINGS, dev: true, open: false });

        // Assert
        expect({ origin: env.CORS_ORIGIN, dev: env.CUBO_DEV, open: env.CUBO_OPEN }).toEqual({
          origin: 'http://127.0.0.1:4518',
          dev: 'true',
          open: 'false',
        });
      });

      it('writes the switch for remote event senders', () => {
        // Act
        const env = new StartupEnvironment().of({
          ...SETTINGS,
          host: '0.0.0.0',
          remoteEvents: true,
        });

        // Assert
        expect(env.CUBO_REMOTE_EVENTS).toBe('true');
      });

      it('writes an IPv6 host in brackets in the origin', () => {
        // Act
        const env = new StartupEnvironment().of({ ...SETTINGS, host: '::1' });

        // Assert
        expect(env.CORS_ORIGIN).toBe('http://[::1]:4517');
      });
    });
  });
});
