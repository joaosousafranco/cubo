import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

export type StartupOptions = {
  readonly port: number;
  readonly host: string;
  readonly open: boolean;
  readonly dev: boolean;
  readonly help: boolean;
  readonly dataDir: string;
};

export const DEFAULT_PORT = 4517;
const LOOPBACK = '127.0.0.1';

/** The folder data lives in by default, and the one it replaced: the old folder is kept when only it is there. */
const DATA_DIR = '.cubo';
const WAS_DATA_DIR = '.xp-office';

export const USAGE = `Usage: cubo [options]

  --port <number>   Port to listen on (default ${DEFAULT_PORT})
  --host <address>  Address to listen on (default ${LOOPBACK}); anything else allows remote access
  --no-open         Do not open the browser
  --help            Show this help

Data lives in ~/${DATA_DIR} (set CUBO_HOME to change it).`;

export type StartupFailure = { readonly message: string };

/** Tells whether a path is there, so an office kept under the old folder is found without being moved. */
export type FolderCheck = (path: string) => boolean;

export function parseStartupOptions(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  exists: FolderCheck = existsSync,
): StartupOptions | StartupFailure {
  const parsed = safeParse(argv);
  if ('message' in parsed) return parsed;
  const port = Number(parsed.port ?? env.CUBO_PORT ?? env.XP_OFFICE_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { message: `${parsed.port} is not a valid port.` };
  return {
    port,
    host: parsed.host ?? LOOPBACK,
    open: parsed.open ?? true,
    dev: parsed.dev ?? false,
    help: parsed.help ?? false,
    dataDir: env.CUBO_HOME || env.XP_OFFICE_HOME || defaultDataDir(exists),
  };
}

/** The data folder to use: the brand's, unless only the old one is there, so existing offices open unchanged. */
function defaultDataDir(exists: FolderCheck): string {
  const home = homedir();
  const current = join(home, DATA_DIR);
  const was = join(home, WAS_DATA_DIR);
  return !exists(current) && exists(was) ? was : current;
}

export function allowsRemoteAccess(options: StartupOptions): boolean {
  return options.host !== LOOPBACK && options.host !== 'localhost' && options.host !== '::1';
}

function safeParse(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      allowNegative: true,
      options: {
        port: { type: 'string' },
        host: { type: 'string' },
        open: { type: 'boolean' },
        dev: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    }).values;
  } catch (error) {
    return { message: String(error) };
  }
}
