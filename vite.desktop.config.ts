import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/** The desktop app's main process: the tray icon that runs the office's server. */
export default defineConfig({
  build: {
    ssr: true,
    outDir: resolve(import.meta.dirname, 'dist/desktop'),
    emptyOutDir: true,
    target: 'node22',
    rollupOptions: {
      input: { main: resolve(import.meta.dirname, 'src/desktop/main.ts') },
      external: ['electron'],
      output: { entryFileNames: '[name].js' },
    },
  },
});
