import type { StartupSettings } from './models/StartupSettings';

/** Room for a message's attachments: 50 MB of files is about 67 MB of base64. */
const JSON_BODY_LIMIT = '80mb';

/** The variables the app and office configurations read. */
export type StartupVariables = {
  readonly APP_PORT: string;
  readonly CORS_ORIGIN: string;
  readonly JSON_BODY_LIMIT: string;
  readonly LOG_LEVELS: string;
  readonly CUBO_DATA_DIR: string;
  readonly CUBO_HOST: string;
  readonly CUBO_DEV: string;
  readonly CUBO_OPEN: string;
  readonly CUBO_REMOTE_EVENTS: string;
};

/**
 * The environment the office's configuration reads, written from how it was started: the same schemas then check
 * the command line and the environment alike. Only the office's own origin may call it from a browser.
 */
export class StartupEnvironment {
  of({ port, host, open, dev, dataDir, remoteEvents }: StartupSettings): StartupVariables {
    const origin = `http://${host.includes(':') ? `[${host}]` : host}:${dev ? port + 1 : port}`;
    return {
      APP_PORT: String(port),
      CORS_ORIGIN: origin,
      JSON_BODY_LIMIT,
      LOG_LEVELS: 'warn,error,fatal',
      CUBO_DATA_DIR: dataDir,
      CUBO_HOST: host,
      CUBO_DEV: String(dev),
      CUBO_OPEN: String(open),
      CUBO_REMOTE_EVENTS: String(remoteEvents),
    };
  }
}
