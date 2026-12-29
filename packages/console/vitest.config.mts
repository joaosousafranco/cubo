import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

// Importing the module graph again for every test file took most of the run, so test files share
// their worker's modules and document, and test/setup.ts resets what a file may leave behind. A
// file that mocks a module itself, or resets the modules, needs a fresh module graph for its mocks
// to apply and must not hand them to the files after it, so it keeps its own.
const OWN_MODULES = /\bvi\s*\.\s*(mock|doMock|unmock|doUnmock|hoisted|resetModules)\b/;
const INCLUDE = ['src/**/*.test.{ts,tsx}', 'vite/**/*.test.ts'];

const filesWithOwnModules = globSync(INCLUDE, { cwd: import.meta.dirname }).filter((file) =>
  OWN_MODULES.test(readFileSync(join(import.meta.dirname, file), 'utf8')),
);

export default defineConfig({
  plugins: [react()],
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
    environment: 'jsdom',
    // Files share their worker's globals: spies and stubs a test makes are undone after it.
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    setupFiles: ['./test/setup.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'shared-modules',
          include: INCLUDE,
          exclude: [...configDefaults.exclude, ...filesWithOwnModules],
          isolate: false,
        },
      },
      { extends: true, test: { name: 'own-modules', include: filesWithOwnModules } },
    ],
    css: { include: [/global\.css/] },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.{ts,tsx}', 'vite/**/*.ts'],
      exclude: [
        '**/*.test.{ts,tsx}',
        'src/main.tsx',
        'src/ui/i18n/**',
        'src/ui/components/primitives/**',
        'src/ui/app/AppBindings.ts',
        'src/**/ports/**',
        '**/*.types.ts',
      ],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
});
