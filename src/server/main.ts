#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { Fail } from '@jsfsi-core/ts-crossplatform';

import type { ToolShim } from './adapters/acp/ACPToolServers';
import { dataFolderProblem } from './adapters/cli/DataFolderProblem';
import { allowsRemoteAccess, parseStartupOptions, USAGE } from './adapters/cli/StartupOptions';
import { createHttpServer } from './adapters/http/HttpServer';
import { MCP_PATH } from './adapters/mcp/McpEndpoint';
import { loadOrCreateAccessToken } from './adapters/persistence/AccessTokenFile';
import { openBrowser } from './adapters/system/BrowserLauncher';
import { NodeFolderBrowser } from './adapters/system/NodeFolderBrowser';
import { forgetElectronMarker, nodeRuntime } from './adapters/system/NodeRuntime';
import { createOffice } from './application/composition/Office';
import { StorageFailure } from './domain/models/shared/failures/StorageFailure';

const DEV_WEB_PORT_OFFSET = 1;

const say = (text: string): void => void process.stdout.write(`${text}\n`);
const complain = (text: string): void => void process.stderr.write(`${text}\n`);

async function main(): Promise<void> {
  forgetElectronMarker();
  // Started by the desktop app: it lets go of this channel to stop the office, the same way on every OS, or when it
  // dies. Heard from the start: until the office listens there is nothing to stop cleanly, so it just exits.
  let release = (): void => process.exit(0);
  if (process.send) {
    if (!process.connected) process.exit(0);
    process.on('disconnect', () => release());
  }
  const options = parseStartupOptions(process.argv.slice(2), process.env);
  if ('message' in options) {
    complain(`${options.message}\n\n${USAGE}`);
    process.exit(2);
  }
  if (options.help) {
    say(USAGE);
    return;
  }

  // A data folder the account may not use stops the office with what to do about it, never a stack trace.
  const office = createOffice({ dataDir: options.dataDir, toolShim: toolShim() });
  const [, startFailure] = await office.start().catch((error: unknown) => Fail(new StorageFailure(error)));
  if (startFailure) {
    complain(dataFolderProblem(options.dataDir, startFailure, process.platform));
    process.exit(1);
  }
  const token = await loadOrCreateAccessToken(join(options.dataDir, 'token')).catch((error: unknown) => {
    complain(dataFolderProblem(options.dataDir, error, process.platform));
    return process.exit(1);
  });

  const webRoot = resolve(import.meta.dirname, '../web');
  const app = await createHttpServer({
    router: office.router,
    queries: office.queries,
    usage: office.usage,
    tasks: office.conversations,
    hub: office.hub,
    folders: new NodeFolderBrowser(),
    files: office.files,
    terminals: office.terminals,
    token,
    allowAnyHost: allowsRemoteAccess(options),
    mcp: {
      taskFor: (token) => office.grants.taskFor(token),
      tools: (taskId) => office.toolbox.toolsFor(taskId),
      prompts: office.prompts,
    },
    ...(!options.dev && existsSync(join(webRoot, 'index.html')) ? { webRoot } : {}),
  });
  const listening = await app.listen({ port: options.port, host: options.host }).then(
    () => true,
    (error: unknown) => {
      complain(`Cubo could not listen on ${options.host}:${options.port}: ${String(error)}`);
      return false;
    },
  );
  if (!listening) {
    await office.stop();
    process.exit(1);
  }

  // Agents run on this computer: they reach the office's tools on the loopback address unless it listens elsewhere only.
  const toolsHost = ['0.0.0.0', '::', '127.0.0.1', 'localhost'].includes(options.host) ? '127.0.0.1' : options.host;
  office.grants.listen(`http://${toolsHost.includes(':') ? `[${toolsHost}]` : toolsHost}:${options.port}${MCP_PATH}`);

  const shownHost = allowsRemoteAccess(options) ? options.host : '127.0.0.1';
  const webPort = options.dev ? options.port + DEV_WEB_PORT_OFFSET : options.port;
  const url = `http://${shownHost}:${webPort}/?token=${token}`;
  say(`Cubo is running at ${url}`);
  if (allowsRemoteAccess(options)) {
    say('Remote access is on: anyone who has this link can run agents on this computer.');
  }
  if (options.open && !options.dev) openBrowser(url);

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    say('Stopping Cubo…');
    await app.close();
    await office.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
  release = () => void stop();
}

/** The stdio bridge to the office's tools: the built script next to this one, or the source through tsx in development. */
function toolShim(): ToolShim | undefined {
  const { command, env } = nodeRuntime();
  const built = join(import.meta.dirname, 'mcp-shim.js');
  if (existsSync(built)) return { command, args: [built], env };
  const source = join(import.meta.dirname, 'mcp-shim.ts');
  if (!existsSync(source)) return undefined;
  return { command, args: ['--import', import.meta.resolve('tsx'), source], env };
}

void main();
