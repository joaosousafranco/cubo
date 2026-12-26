// The built office's providers in this process (Nest application context, no HTTP), on a scratch data folder: the real
// classes from packages/core-api/dist measure what the office gives its agents. No agent is started.
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ensureFakeOffice, ROOT } from './office.mjs';

const require = createRequire(join(ROOT, 'packages/core-api/package.json'));
const DIST = join(ROOT, 'packages/core-api/dist/src');

/** A module of the built core-api, by its path under `dist/src`. */
export const dist = (path) => require(join(DIST, path));
/** A package as core-api resolves it. */
export const corePackage = (name) => require(name);

/** Runs `use(app)` on a started office context, then stops it and removes its data folder. */
export async function withOfficeContext(use) {
  const dataDir = await mkdtemp(join(tmpdir(), 'cubo-perf-context-'));
  await ensureFakeOffice(dataDir);
  require('reflect-metadata');
  const { NestFactory } = require('@nestjs/core');
  const { StartupOptions } = dist('app/startup-options/StartupOptions');
  const { StartupEnvironment } = dist('app/startup-options/StartupEnvironment');
  const options = new StartupOptions().parse([], { CUBO_HOME: dataDir });
  Object.assign(process.env, new StartupEnvironment().of(options));
  const { AppModule } = dist('app/app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  const { OfficeLifecycle } = dist('app/office-lifecycle/OfficeLifecycle');
  const lifecycle = app.get(OfficeLifecycle);
  try {
    const [, failure] = await lifecycle.start();
    if (failure) throw new Error(`The office did not start: ${failure.message ?? failure}`);
    return await use(app);
  } finally {
    await lifecycle.stop().catch(() => undefined);
    await app.close();
    await rm(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

/** Every agent type the office has on a fresh start: the built-in ones. */
export async function builtInTypes(app) {
  const { AgentTypesRepository } = dist('repositories/agent-types-repository/AgentTypesRepository');
  const [types, failure] = await app.get(AgentTypesRepository).list();
  if (failure) throw new Error(`Could not list the agent types: ${failure.message}`);
  return types.filter((type) => type.builtIn);
}
