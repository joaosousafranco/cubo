import { defineConfig } from 'vitest/config';

import { baseConfig, runOrder, unitProjects } from './test/vitest-projects.mts';

export default defineConfig({
  ...baseConfig,
  test: {
    sequence: runOrder,
    projects: unitProjects(),
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/main.ts',
        'src/mcp-shim.ts',
        'src/**/models/**/*.model.ts',
      ],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
});
