import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const SERVER_PORT = Number(process.env.CUBO_PORT ?? process.env.XP_OFFICE_PORT ?? 4517);

export default defineConfig({
  root: resolve(import.meta.dirname, 'src/web'),
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve(import.meta.dirname, 'dist/web'),
    emptyOutDir: true,
    // Served from the local Cubo server, never over the internet: one ~300 kB gzipped bundle loads instantly.
    chunkSizeWarningLimit: 1200,
  },
  server: {
    port: SERVER_PORT + 1,
    proxy: { '/api': { target: `http://127.0.0.1:${SERVER_PORT}`, ws: true, changeOrigin: true } },
  },
});
