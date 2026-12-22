import 'reflect-metadata';

import * as path from 'node:path';

import { loadEnvConfig } from '@jsfsi-core/ts-nodejs';
import { afterAll, beforeEach, vi } from 'vitest';

// dotenv prints an "injected env … tip" banner on every load unless told to be quiet.
process.env.DOTENV_CONFIG_QUIET = 'true';
loadEnvConfig({ env: 'test', configPath: path.resolve(__dirname, '../configuration') });

// Test files share their worker's modules (test/vitest-projects.mts), so what one leaves behind
// would reach the next: fake timers, stubbed variables and globals, and spies.
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Every test runs within Vitest's default 5 s. One that needs longer is slow at its cause and is
// fixed there, never given more time, so a test that raises its own timeout fails here.
const TEST_TIMEOUT_CEILING_MS = 5_000;

beforeEach(({ task }) => {
  if (task.timeout > TEST_TIMEOUT_CEILING_MS) {
    throw new Error(
      `"${task.name}" raises its timeout to ${task.timeout} ms; a test runs within ${TEST_TIMEOUT_CEILING_MS} ms`,
    );
  }
});
