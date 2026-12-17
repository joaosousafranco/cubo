import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'server',
          environment: 'node',
          include: ['src/server/**/*.test.ts', 'src/shared/**/*.test.ts'],
          testTimeout: 20000,
        },
      },
      {
        extends: true,
        test: {
          name: 'desktop',
          environment: 'node',
          include: ['src/desktop/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'web',
          environment: 'jsdom',
          include: ['src/web/**/*.test.{ts,tsx}'],
          setupFiles: ['./src/web/test/setup.ts'],
          css: { include: [/global\.css/] },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.test.{ts,tsx}',
        'src/server/main.ts',
        'src/server/mcp-shim.ts',
        'src/desktop/main.ts',
        'src/desktop/adapters/electron/**',
        'src/server/application/composition/**',
        'src/web/main.tsx',
        'src/web/test/**',
        'src/server/test/**',
        'src/web/ui/i18n/**',
        'src/web/ui/components/primitives/**',
        'src/web/ui/app/AppBindings.ts',
        'src/shared/contract/**',
        '**/ports/**',
        '**/*.types.ts',
      ],
      thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 },
    },
  },
});
