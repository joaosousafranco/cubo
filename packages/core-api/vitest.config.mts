import { fileURLToPath } from 'node:url';

import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  esbuild: false,
  oxc: false,
  plugins: [swc.vite()],
  resolve: {
    alias: [
      {
        find: /^@cubo\/contract\/(.*)$/,
        replacement: fileURLToPath(new URL('../contract/src/$1', import.meta.url)),
      },
    ],
  },
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./test/test.setup.ts'],
    include: ['src/**/*.unit.test.ts'],
    testTimeout: 20000,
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
  ssr: {
    noExternal: [/@jsfsi-core\/.*/],
  },
});
