import { beforeEach } from 'vitest';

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
