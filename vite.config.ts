import { defineConfig } from 'vite';
// @ts-ignore — plain JS build helper
import { pwa } from './tools/vite-pwa.mjs';

// base './' : the game must work from any sub-path (static hosting, sandboxed iframe).
export default defineConfig({
  base: './',
  plugins: [pwa()],
  // Per-checkout cache so several dev servers (git worktrees sharing node_modules) never race.
  cacheDir: '.vite-cache',
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 2500 },
  server: { host: true },
  // Declared up front so the dev server pre-bundles them in ONE pass. Discovered lazily, three/webgpu and three/tsl ended
  // up in two bundles with two copies of three ("Multiple instances of Three.js", broken TSL) on the first load.
  optimizeDeps: {
    include: ['three/webgpu', 'three/tsl', 'three-mesh-bvh', 'three/addons/loaders/GLTFLoader.js', 'three/addons/geometries/RoundedBoxGeometry.js', 'three/addons/tsl/display/FXAANode.js', 'three/addons/utils/SkeletonUtils.js'],
  },
});
