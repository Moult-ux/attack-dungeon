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
 * Check with tools/pwa-check.mjs, whose server answers like Cloudflare (vite preview does not redirect /index.html).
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

const PAGE = './';

// Cloudflare answers /index.html with a redirect to /, and a browser REFUSES a redirected response for a page
// (net::ERR_FAILED: the app opened once, then never again). So the page is stored under its real address, './', and
// whatever a host redirects anyway is rebuilt as a plain response.
const plain = (r) => r.redirected ? new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('Content-Type') ?? '' } }) : r;

// Caches of older versions, and whether one of them holds such a redirected page (that install can no longer open).
async function olderCaches() {
  const keys = (await caches.keys()).filter((k) => k.startsWith('cite-perchee-') && k !== CACHE);
  const broken = [];
  for (const k of keys) if ((await (await caches.open(k)).match('index.html', { ignoreVary: true }))?.redirected) broken.push(k);
  return { keys, broken };
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    // cache: 'reload' skips the HTTP cache, so an unhashed file (kit.glb…) is never stored stale. All files or nothing.
    const got = await Promise.all(FILES.map(async (f) => {
      const r = await fetch(new Request(f, { cache: 'reload' }));
      if (!r.ok) throw new Error(f + ': ' + r.status);
      return [f, plain(r)];
    }));
    const cache = await caches.open(CACHE);
    await Promise.all(got.map(([f, r]) => cache.put(f, r)));
    // Repairing a broken install cannot wait for the next launch: that launch would fail too.
    if ((await olderCaches()).broken.length) await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const { keys, broken } = await olderCaches();
    const playing = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).length > 0;
    for (const k of keys) {
      // A repair may happen while a game of the old version is still running in a tab: leave it its files (they go with the
      // next update), only the bad page is removed.
      if (playing && broken.includes(k)) await (await caches.open(k)).delete('index.html', { ignoreVary: true });
      else await caches.delete(k);
    }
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
    // Pages (with or without ?monde=…) are always the cached PAGE: instant start, works offline.
    // ignoreVary: the game's scripts are requested in CORS mode (with an Origin header); a host answering
    // "Vary: Origin" would otherwise never match the copies stored at install.
    const hit = req.mode === 'navigate' ? await cache.match(PAGE, { ignoreVary: true }) : await cache.match(req, { ignoreSearch: true, ignoreVary: true });
    if (hit) return hit;
    // A tab still running an older version (see 'activate') finds its own files here.
    if (req.mode !== 'navigate') { const old = await caches.match(req, { ignoreSearch: true, ignoreVary: true }); if (old) return old; }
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
      // The page is fetched as './' (see PAGE in the service worker), never as index.html.
      const urls = files.map((f) => (f === 'index.html' ? './' : f));
      const hash = createHash('sha256').update(serviceWorker('', urls));
      for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest('hex').slice(0, 12);
      writeFileSync(join(outDir, 'sw.js'), serviceWorker(version, urls));
      console.log(`pwa: sw.js ${version}, ${files.length} files precached`);
    },
  };
}
