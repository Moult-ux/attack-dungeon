/**
 * Installable app (PWA) for the plain `vite build` (dist/): manifest, icons, iOS tags, and a service worker that
 * precaches EVERY file of the build, so the game opens instantly and plays offline once it has been opened once.
 *
 * Skipped for the claude.ai artifact build (VITE_PACK_GLB=1): a sandboxed iframe cannot install an app nor register
 * a service worker, and the host caches the files itself.
 *
 * The service worker is written after the build (closeBundle) with the list of files and a version made from their
 * bytes: any change to any file makes a new sw.js, which the browser downloads in the background; src/core/pwa.ts
 * switches to it at the next launch, never in the middle of a game.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

const NAME = 'La Cité Perchée';
const SKY = '#7ec8ff';

const manifest = {
  name: NAME,
  short_name: 'Cité Perchée',
  description: 'Un jeu 3D dans une cité médiévale perchée au-dessus des nuages, et une nuit pleine de zombies.',
  lang: 'fr',
  id: './',
  start_url: './',
  scope: './',
  display: 'fullscreen',
  display_override: ['fullscreen', 'standalone'],
  orientation: 'any',
  background_color: SKY,
  theme_color: SKY,
  categories: ['games', 'kids'],
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

/** Static hosts that read `_headers` (Netlify, Cloudflare Pages): the service worker and the page are always revalidated. */
const HEADERS = `/sw.js
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/
  Cache-Control: no-cache
/manifest.webmanifest
  Content-Type: application/manifest+json
/assets/*.js
  Cache-Control: public, max-age=31536000, immutable
/assets/*.css
  Cache-Control: public, max-age=31536000, immutable
`;

/** Files never precached: host config, and the service worker itself. */
const SKIP = new Set(['sw.js', '_headers', '_redirects', 'netlify.toml']);

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

function serviceWorker(version, files) {
  return `// Généré par tools/vite-pwa.mjs — ne pas modifier à la main.
const CACHE = 'cite-perchee-${version}';
const FILES = ${JSON.stringify(files)};

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the HTTP cache, so an unhashed file (kit.glb…) is never stored stale.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('cite-perchee-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// The page asks for it at launch when an update is waiting (src/core/pwa.ts).
self.addEventListener('message', (e) => { if (e.data === 'skip-waiting') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Pages (with or without ?monde=…) are always the cached index.html: instant start, works offline.
    // ignoreVary: the game's scripts are requested in CORS mode (with an Origin header); a host answering
    // "Vary: Origin" would otherwise never match the copies stored at install.
    const hit = req.mode === 'navigate' ? await cache.match('index.html', { ignoreVary: true }) : await cache.match(req, { ignoreSearch: true, ignoreVary: true });
    if (hit) return hit;
    return fetch(req);
  })());
});
`;
}

export function pwa() {
  let outDir = 'dist';
  let off = false;
  return {
    name: 'cite-perchee-pwa',
    apply: 'build',
    configResolved(cfg) {
      outDir = resolve(cfg.root, cfg.build.outDir);
      off = cfg.env.VITE_PACK_GLB === '1' || process.env.VITE_PACK_GLB === '1';
    },
    transformIndexHtml() {
      if (off) return [];
      return [
        { tag: 'link', attrs: { rel: 'manifest', href: 'manifest.webmanifest' }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'icon', type: 'image/png', sizes: '192x192', href: 'icons/icon-192.png' }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: 'icons/apple-touch-icon.png' }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'mobile-web-app-capable', content: 'yes' }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-capable', content: 'yes' }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: manifest.short_name } , injectTo: 'head' },
      ];
    },
    closeBundle() {
      if (off) return;
      writeFileSync(join(outDir, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));
      writeFileSync(join(outDir, '_headers'), HEADERS);
      const files = walk(outDir).map((p) => relative(outDir, p).split(sep).join('/')).filter((f) => !SKIP.has(f)).sort();
      const hash = createHash('sha256').update(serviceWorker('', files));
      for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest('hex').slice(0, 12);
      writeFileSync(join(outDir, 'sw.js'), serviceWorker(version, files));
      console.log(`pwa: sw.js ${version}, ${files.length} files precached`);
    },
  };
}
