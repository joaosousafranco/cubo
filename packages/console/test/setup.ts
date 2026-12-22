import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';

import { afterAll, vi } from 'vitest';
// Before any test fakes the timers: it keeps the real ones its waits turn the event loop with.
import './flush';
import i18n from '../src/ui/i18n/i18n';

// Every test runs within Vitest's default 5 s. One that needs longer is slow at its cause and is
// fixed there, never given more time, so a test that raises its own timeout fails here.
const TEST_TIMEOUT_CEILING_MS = 5_000;

/** Every test starts in English, the language settled before anything renders. */
beforeEach(async ({ task }) => {
  if (task.timeout > TEST_TIMEOUT_CEILING_MS) {
    throw new Error(
      `"${task.name}" raises its timeout to ${task.timeout} ms; a test runs within ${TEST_TIMEOUT_CEILING_MS} ms`,
    );
  }
  await i18n.changeLanguage('en');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

// Test files share their worker's modules and document (vitest.config.mts): what one leaves behind
// must not reach the next.
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
});

/** jsdom has no layout, so nothing ever resizes; Radix only needs the constructor to exist. */
class NoResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
globalThis.ResizeObserver ??= NoResizeObserver;

// Testing Library finds fake timers only through Jest's global: without it, a test that fakes
// setTimeout hangs in every findBy and waitFor, which drain React's work on a zero-delay timeout.
// With it they advance the fake clock instead of waiting on the real one.
Object.assign(globalThis, {
  jest: { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) },
});
