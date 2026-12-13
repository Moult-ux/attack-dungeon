import { defineConfig } from 'vite';

// base './' : the game must work from any sub-path (static hosting, sandboxed iframe).
export default defineConfig({
  base: './',
  // Per-checkout cache so several dev servers (git worktrees sharing node_modules) never race.
  cacheDir: '.vite-cache',
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 2500 },
  server: { host: true },
});
