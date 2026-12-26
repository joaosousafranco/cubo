import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import type { StartupFailure } from './models/StartupFailure';
import type { StartupSettings } from './models/StartupSettings';

/** Tells whether a path is there, so an office kept under the old folder is found without being moved. */
export type FolderCheck = (path: string) => boolean;

export const DEFAULT_PORT = 4517;
const LOOPBACK = '127.0.0.1';
const LOOPBACKS = [LOOPBACK, 'localhost', '::1'];

/** The folder data lives in by default, and the one it replaced: the old folder is kept when only it is there. */
const DATA_DIR = '.cubo';
const WAS_DATA_DIR = '.xp-office';

const USAGE = `Usage: cubo [options]

  --port <number>   Port to listen on (default ${DEFAULT_PORT})
  --host <address>  Address to listen on (default ${LOOPBACK}); anything else allows remote access
  --remote-events   With --host: let event senders on other computers in, for event sources that sign
  --no-open         Do not open the browser
  --help            Show this help

Data lives in ~/${DATA_DIR} (set CUBO_HOME to change it).`;

/** Reads how the office was started: its command line and the environment it was started in. */
export class StartupOptions {
  static readonly USAGE = USAGE;

  constructor(private readonly exists: FolderCheck = existsSync) {}

  parse(
    argv: readonly string[],
    env: Readonly<Record<string, string | undefined>>,
  ): StartupSettings | StartupFailure {
    const parsed = this.flags(argv);
    if ('message' in parsed) return parsed;
    const port = Number(parsed.port ?? env.CUBO_PORT ?? env.XP_OFFICE_PORT ?? DEFAULT_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      return { message: `${parsed.port} is not a valid port.` };
    const host = parsed.host ?? LOOPBACK;
    const remoteEvents = parsed['remote-events'] ?? false;
    if (remoteEvents && LOOPBACKS.includes(host))
      return {
        message: '--remote-events needs --host with an address other than this computer’s.',
      };
    return {
      port,
      host,
      open: parsed.open ?? true,
      dev: parsed.dev ?? false,
      help: parsed.help ?? false,
      remoteEvents,
      dataDir: env.CUBO_HOME || env.XP_OFFICE_HOME || this.defaultDataDir(),
    };
  }

  /** Whether the office listens beyond this computer, where anyone with its link may run agents here. */
  allowsRemoteAccess({ host }: StartupSettings): boolean {
    return !LOOPBACKS.includes(host);
  }

  /** The data folder to use: the brand's, unless only the old one is there, so existing offices open unchanged. */
  private defaultDataDir(): string {
    const home = homedir();
    const current = join(home, DATA_DIR);
    const was = join(home, WAS_DATA_DIR);
    return !this.exists(current) && this.exists(was) ? was : current;
  }

  private flags(argv: readonly string[]) {
    try {
      return parseArgs({
        args: [...argv],
        allowNegative: true,
        options: {
          port: { type: 'string' },
          host: { type: 'string' },
          'remote-events': { type: 'boolean' },
          open: { type: 'boolean' },
          dev: { type: 'boolean' },
          help: { type: 'boolean', short: 'h' },
        },
      }).values;
    } catch (error) {
      return { message: String(error) };
    }
  }
}
