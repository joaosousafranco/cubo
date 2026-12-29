import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

import { PureLibrarySchemas } from './vite/PureLibrarySchemas';

const SERVER_PORT = Number(process.env.CUBO_PORT ?? 4517);

export default defineConfig({
  plugins: [react(), tailwindcss(), new PureLibrarySchemas()],
  resolve: {
    alias: [
      {
        find: /^@cubo\/contract\/(.*)$/,
        replacement: fileURLToPath(new URL('../contract/src/$1', import.meta.url)),
      },
    ],
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Served from the local Cubo server, never over the internet: one ~300 kB gzipped bundle loads instantly.
    chunkSizeWarningLimit: 1200,
    // `@jsfsi-core/ts-react` is one file with a bare `import 'firebase/compat/auth'` for its sign-in classes, which the
    // console does not use (biome.json keeps it so). Without this, all of firebase stays in the initial chunk.
    rolldownOptions: {
      treeshake: {
        moduleSideEffects: [{ test: /[\\/]node_modules[\\/]@?firebase[\\/]/, sideEffects: false }],
      },
    },
  },
  server: {
    // The link Cubo prints is on 127.0.0.1; `localhost` alone may listen on the IPv6 loopback only.
    host: '127.0.0.1',
    port: SERVER_PORT + 1,
    // A busy port must fail rather than move, or the printed link points at the wrong one.
    strictPort: true,
    proxy: { '/api': { target: `http://127.0.0.1:${SERVER_PORT}`, ws: true, changeOrigin: true } },
  },
});
