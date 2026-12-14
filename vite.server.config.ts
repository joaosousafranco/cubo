import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    ssr: true,
    outDir: resolve(import.meta.dirname, 'dist/server'),
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'src/server/main.ts'),
        // Started by agents that cannot reach the office's MCP server over HTTP.
        'mcp-shim': resolve(import.meta.dirname, 'src/server/mcp-shim.ts'),
      },
      output: { entryFileNames: '[name].js' },
    },
  },
});
