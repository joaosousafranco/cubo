import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';

import { afterAll, vi } from 'vitest';
// Before any test fakes the timers: it keeps the real ones its waits turn the event loop with.
import './flush';
import { loadDocsTexts } from '../src/ui/i18n/DocsTexts';
import i18n from '../src/ui/i18n/i18n';

// The Docs page's texts load on their own in the app; tests that render it find them already in.
await Promise.all([loadDocsTexts('en'), loadDocsTexts('pt-PT')]);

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
  // Testing Library turns this off while it waits and puts back what it found. Two acts that overlap
  // (an action not awaited before the next wait) make it put back "off", and every test after it in
  // the shared worker then fails; each test starts with it on, so one's slip stays its own.
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await i18n.changeLanguage('en');
});

// jsdom runs every animation frame from one timer it keeps in a private field and sets another only
// once that one has fired. A frame asked for while a test fakes setTimeout puts that timer on the
// fake clock, and if the real timers return before the clock reaches it (a test that restores them
// itself, or ends first) the field stays taken: no frame runs again for the rest of the worker,
// which the files now share, and every `requestAnimationFrame` waits for ever. So frames run on the
// real timer taken before any test fakes it, a frame long (60 per second, as jsdom does), and each
// test starts with none asked for.
const FRAME_MS = 1000 / 60;
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const askedFrames = new Map<number, FrameRequestCallback>();
let lastFrameHandle = 0;
let frameTimer: ReturnType<typeof setTimeout> | undefined;

const runFrames = () => {
  frameTimer = undefined;
  const now = performance.now();
  const callbacks = [...askedFrames.entries()];
  askedFrames.clear();
  for (const [, callback] of callbacks) {
    callback(now);
  }
};

window.requestAnimationFrame = (callback) => {
  lastFrameHandle += 1;
  askedFrames.set(lastFrameHandle, callback);
  frameTimer ??= realSetTimeout(runFrames, FRAME_MS);
  return lastFrameHandle;
};
window.cancelAnimationFrame = (handle) => {
  askedFrames.delete(handle);
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  askedFrames.clear();
  realClearTimeout(frameTimer);
  frameTimer = undefined;
  localStorage.clear();
});

// Test files share their worker's modules and document (vitest.config.mts): what one leaves behind
// must not reach the next.
afterAll(() => {
  vi.useRealTimers();
  localStorage.clear();
});

/** jsdom has no layout, so nothing ever resizes; Radix only needs the constructor to exist. */
class NoResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
globalThis.ResizeObserver ??= NoResizeObserver;

// Nor is anything ever over anything else: a test that covers an element says what is on top there.
document.elementFromPoint ??= () => null;

// Testing Library finds fake timers only through Jest's global: without it, a test that fakes
// setTimeout hangs in every findBy and waitFor, which drain React's work on a zero-delay timeout.
// With it they advance the fake clock instead of waiting on the real one.
Object.assign(globalThis, {
  jest: { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) },
});
