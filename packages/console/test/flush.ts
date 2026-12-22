import { createRequire } from 'node:module';

import { act, configure, getConfig } from '@testing-library/react';

// The switch Testing Library's own `waitFor` turns on while it retries, which its types leave out.
declare module '@testing-library/dom' {
  interface Config {
    _disableExpensiveErrorDiagnostics?: boolean;
  }
}

type ReactScheduler = {
  unstable_IdlePriority: number;
  unstable_scheduleCallback: (priority: number, callback: () => void) => unknown;
  unstable_cancelCallback: (task: unknown) => void;
};

// The scheduler React renders through: the copy react-dom itself requires, which is not the one
// a plain import would find.
const reactScheduler: ReactScheduler = createRequire(
  createRequire(import.meta.url).resolve('react-dom'),
)('scheduler');

// Taken when the module loads (`test/setup.ts` imports it), before any test fakes the timers, so
// a flush and a wait still turn the real event loop under `vi.useFakeTimers()`.
const realSetImmediate = globalThis.setImmediate;
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

const nextTurn = () => new Promise<void>((resolve) => realSetImmediate(() => resolve()));

// Lets every promise already resolved run, and the work they start at once, inside act.
export const flushPromises = (): Promise<void> => act(nextTurn);

// A try that is not the last one builds its failure without the costly parts (the DOM, the
// roles), as Testing Library's own `waitFor` does.
const quietly = <T>(assertion: () => T): T => {
  configure({ _disableExpensiveErrorDiagnostics: true });
  try {
    return assertion();
  } finally {
    configure({ _disableExpensiveErrorDiagnostics: false });
  }
};

const holds = async <T>(assertion: () => T | Promise<T>, timeout: number): Promise<T> => {
  let expired = false;
  const deadline = realSetTimeout(() => {
    expired = true;
  }, timeout);

  try {
    while (!expired) {
      try {
        return await quietly(assertion);
      } catch {
        await nextTurn();
      }
    }

    return await assertion();
  } finally {
    realClearTimeout(deadline);
  }
};

// Resolves once React has run every task it scheduled before, and those they schedule in turn
// (an effect, the render it sets off): a task of the lowest priority runs only then.
const reactIdle = (timeout: number) =>
  new Promise<void>((resolve) => {
    const deadline = realSetTimeout(() => {
      reactScheduler.unstable_cancelCallback(task);
      resolve();
    }, timeout);
    const task = reactScheduler.unstable_scheduleCallback(
      reactScheduler.unstable_IdlePriority,
      () => {
        realClearTimeout(deadline);
        resolve();
      },
    );
  });

// Checks an assertion that holds once the work under way settles, trying again at every turn of
// the event loop instead of every 50 ms: a hook's state or a mock's calls change nothing in the
// DOM, so Testing Library's `waitFor` and `vi.waitFor` would wait a whole interval each time. It
// waits as `waitFor` does (React renders as it would in the app) and gives up after the same
// `asyncUtilTimeout`, with the last try's failure in full. Once the assertion holds, it lets
// React finish what it scheduled, so what the same answers set off has settled when the test
// reads on (by polling, `waitFor` left that room by chance). Never inside `act`: it runs the act
// environment as `waitFor` does.
export const eventually = async <T>(assertion: () => T | Promise<T>): Promise<T> => {
  const { asyncWrapper, asyncUtilTimeout } = getConfig();

  const held: T = await asyncWrapper(async () => {
    const result = await holds(assertion, asyncUtilTimeout);
    await reactIdle(asyncUtilTimeout);
    return result;
  });

  return held;
};
