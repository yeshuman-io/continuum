import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// The client imports the simulation core straight from the server module, so
// offline mode and the renderer use exactly the same rules as the server.
const sim = fileURLToPath(new URL('../server/src/sim/index.ts', import.meta.url));

export default defineConfig({
  resolve: { alias: { '@sim': sim } },
  // the walking ground's worker loads the physics engine as a module (docs/world/WALKING.md)
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@mujoco/mujoco'] },
  server: { fs: { allow: ['..'] }, port: 5173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    // the game, and the Emergent bench beside it (docs/world/BENCH.md)
    rollupOptions: { input: { main: fileURLToPath(new URL('index.html', import.meta.url)), bench: fileURLToPath(new URL('bench.html', import.meta.url)) } },
  },
});
