import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// The client imports the simulation core straight from the server module, so
// offline mode and the renderer use exactly the same rules as the server.
const sim = fileURLToPath(new URL('../server/src/sim/index.ts', import.meta.url));

export default defineConfig({
  resolve: { alias: { '@sim': sim } },
  server: { fs: { allow: ['..'] }, port: 5173 },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
