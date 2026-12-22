import { defineConfig } from 'vitest/config';

import { baseConfig, chromeProjects } from './test/vitest-projects.mts';

// The real-Chrome suites, left out of the default run (test/vitest-projects.mts): npm run test:chrome
export default defineConfig({
  ...baseConfig,
  // One Chrome at a time: launches racing each other can stall one past its hook timeout.
  test: { projects: chromeProjects(), fileParallelism: false },
});
