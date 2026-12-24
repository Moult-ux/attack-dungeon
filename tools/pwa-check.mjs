#!/usr/bin/env node
/**
 * Checks the installable app (PWA) of the production build: run `npm run build` first, then
 *
 *   node tools/pwa-check.mjs            everything
 *   node tools/pwa-check.mjs app        parts 1 to 4 only; `repair`: part 5 only (the two can run side by side)
 *
 * Each "launch" is a real one: the browser is closed and started again on the same profile, on the manifest's start_url.
 * The server answers like the real host (Cloudflare static assets), above all /index.html → 307 → /. `vite preview` does
 * not, and hid the bug where the app opened once and never again.
 *
 *  1. install: the first launch stores every file of the build; Chrome finds the app installable;
 *  2. second launch, online;
 *  3. offline (the web server is STOPPED): the Cité, the zombie world and the arena still open;
 *  4. update: a new version downloads in the background, and applies at the next launch, alone in the cache;
 *  5. repair: an app installed with the first service worker (which cannot open any more) opens again at the 2nd launch once
 *     this build is online, even when it is closed after 4 s with none of the new files downloaded; then it updates.
 * Works on a copy of dist/.
 */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const dist = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const tmp = mkdtempSync(join(tmpdir(), 'pwa-check-'));
const site = join(tmp, 'site');
cpSync(dist, site, { recursive: true });
const port = 7300 + Math.floor(Math.random() * 500);
const base = `http://localhost:${port}/`;

const part = process.argv[2];
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails++; };

// ---- the host ----
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.webmanifest': 'application/manifest+json' };
let server = null, stalled = false; // stalled: a network too slow to deliver anything but the page and sw.js
async function online() {
  server = createServer((req, res) => {
    const { pathname, search } = new URL(req.url, base);
    if (stalled && pathname !== '/' && pathname !== '/sw.js') return;
    if (pathname === '/index.html') { res.writeHead(307, { Location: '/' + search }).end(); return; }
    const file = resolve(site, '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(site + sep) || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=0, must-revalidate' }).end(readFileSync(file));
  });
  await new Promise((done, fail) => { server.once('error', fail); server.listen(port, 'localhost', done); });
}
async function offline() {
  if (!server) return;
  const s = server; server = null;
  await new Promise((done) => { s.close(done); s.closeAllConnections(); });
}

// ---- the app: one launch = one browser start ----
let context = null, page = null, problems = [];
async function start(profile) {
  context = await chromium.launchPersistentContext(join(tmp, profile), { viewport: { width: 1024, height: 640 }, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
  page = context.pages()[0] ?? await context.newPage();
  problems = [];
  page.on('requestfailed', (r) => problems.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`[console] ${m.text()}`); });
}
const quit = async () => { await context?.close(); context = null; };
const ready = (p = page) => p.waitForFunction(() => window.__game?.ready === true, null, { timeout: 120000 });
/** Opens the page and waits for the game; returns the error, or '' when it runs. */
async function open(query = '', p = page) {
  try { await p.goto(startUrl + query); await ready(p); return ''; } catch (e) { return e.message.split('\n')[0]; }
}
const cacheState = (p = page) => p.evaluate(async () => {
  const out = {};
  for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).length;
  return out;
});
const until = async (what, fn, ms = 60000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) if (await fn().catch(() => false)) return;
  throw new Error('timeout: ' + what);
};
const installed = async (n) => {
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60000 });
  await until('all files stored', async () => { const v = Object.values(await cacheState()); return v.length === 1 && v[0] === n; });
};

// ---- the versions ----
const newSw = readFileSync(join(dist, 'sw.js'), 'utf8'), newHtml = readFileSync(join(dist, 'index.html'), 'utf8');
const files = JSON.parse(/const FILES = (\[.*\]);/.exec(newSw)[1]);
const startUrl = new URL(JSON.parse(readFileSync(join(dist, 'manifest.webmanifest'), 'utf8')).start_url, base).href;
const putOnline = (html, sw) => { writeFileSync(join(site, 'index.html'), html); writeFileSync(join(site, 'sw.js'), sw); };
const mark = (v) => newHtml.replace('</head>', `<meta name="pwa-check" content="${v}">\n</head>`);
const version = (p = page) => p.evaluate(() => document.querySelector('meta[name=pwa-check]')?.content ?? 'this build');

/** The first service worker ever put online: it stored index.html, hence (on Cloudflare) a redirected page. */
const firstSw = `
const CACHE = 'cite-perchee-first';
const FILES = ${JSON.stringify(files.map((f) => (f === './' ? 'index.html' : f)))};
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', (e) => { e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('cite-perchee-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()); });
self.addEventListener('message', (e) => { if (e.data === 'skip-waiting') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = req.mode === 'navigate' ? await cache.match('index.html', { ignoreVary: true }) : await cache.match(req, { ignoreSearch: true, ignoreVary: true });
    if (hit) return hit;
    return fetch(req);
  })());
});`;

let t = 0, err = '';
try {
  await online();
  if (part !== 'repair') {
  // 1 — install
  await start('app');
  t = Date.now(); err = await open('?webgl=1');
  ok(!err, `first launch (${Date.now() - t} ms) ${err}`);
  await installed(files.length);
  ok(true, `service worker stored all ${files.length} files`);
  const redirected = await page.evaluate(async () => {
    const c = await caches.open((await caches.keys())[0]), bad = [];
    for (const r of await c.keys()) if ((await c.match(r)).redirected) bad.push(r.url);
    return bad;
  });
  ok(!redirected.length, `no stored file is a redirect ${redirected}`);
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors: errors = [] } = await cdp.send('Page.getInstallabilityErrors');
  // A fresh profile started by a test tool may count as private browsing: not a fault of the app.
  const real = errors.filter((e) => e.errorId !== 'in-incognito');
  ok(!real.length, `Chrome finds the app installable ${real.length ? JSON.stringify(real) : ''}`);
  const man = await cdp.send('Page.getAppManifest');
  ok(!man.errors?.length && /La Cité Perchée/.test(man.data ?? ''), 'manifest read without errors');
  await quit();

  // 2 — second launch, exactly the installed app's address
  await start('app');
  t = Date.now(); err = await open();
  ok(!err, `second launch (${Date.now() - t} ms) ${err}`);
  await quit();

  // 3 — offline: the server is gone
  await offline();
  for (const [label, q] of [['app', ''], ['Cité', '?webgl=1&monde=cite'], ['zombies', '?webgl=1&monde=zombies'], ['arene', '?webgl=1&monde=arene']]) {
    await start('app');
    t = Date.now(); err = await open(q);
    const world = await page.evaluate(() => document.documentElement.dataset.monde).catch(() => '?');
    ok(!err && (label === 'app' || world === label.replace('Cité', 'cite')), `offline launch: ${label} (${Date.now() - t} ms) ${err}`);
    // The service worker looking for an update is allowed to fail offline.
    const bad = problems.filter((p) => !p.includes('/sw.js'));
    ok(!bad.length, `offline ${label}: no errors ${bad.join(' | ')}`);
    await quit();
  }

  // 4 — a new version goes online
  putOnline(mark('v2'), newSw.replace(/const CACHE = 'cite-perchee-[^']+'/, "const CACHE = 'cite-perchee-pwacheck2'"));
  await online();
  await start('app');
  err = await open();
  ok(!err && await version() === 'this build', `new version online: the running game keeps its version (no reload mid-game) ${err}`);
  await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then((r) => !!r?.waiting), null, { timeout: 60000, polling: 500 });
  ok(await version() === 'this build', 'the new version is downloaded and waits');
  await quit();
  await start('app');
  await page.goto(startUrl);
  await until('the next launch runs the new version', async () => await version() === 'v2');
  await ready();
  await installed(files.length);
  ok('cite-perchee-pwacheck2' in await cacheState(), 'the next launch runs the new version, old cache removed');
  await quit();

  }
  if (part !== 'app') {
  // 5 — repair of the installs made with the first service worker
  putOnline(mark('first'), firstSw);
  await start('broken');
  err = await open();
  await installed(files.length);
  await quit();
  await start('broken');
  err = await open();
  ok(/ERR_FAILED/.test(err), `repair: the old version is broken as on the phones (${err})`);
  await quit();

  putOnline(newHtml, newSw);
  stalled = true;
  await start('broken');
  err = await open();
  ok(/ERR_FAILED/.test(err), 'repair: the first launch after the new version went online still fails');
  await new Promise((r) => setTimeout(r, 4000));
  await quit();
  await start('broken');
  err = await open();
  ok(!err && await version() === 'first', `repair: opens again at launch 2, closed after 4 s, no new file downloaded ${err}`);
  await quit();
  stalled = false;
  await start('broken');
  err = await open();
  await until('the new version is downloaded', async () => await version() === 'this build' || await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => !!r?.waiting)));
  await quit();
  await start('broken');
  await page.goto(startUrl);
  await until('repair: updated', async () => await version() === 'this build');
  await ready();
  await installed(files.length);
  ok(true, 'repair: then runs the new version, old cache removed');
  await quit();
  await offline();
  await start('broken');
  err = await open();
  ok(!err && await version() === 'this build', `repair: then opens offline ${err}`);
  await quit();
  }
} catch (e) {
  ok(false, String(e?.stack ?? e) + '\n  ' + problems.join('\n  ') + '\n  boot: ' + (await page?.textContent('#boot-text', { timeout: 1000 }).catch(() => '?')));
} finally {
  await quit().catch(() => {});
  await offline();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(fails ? `pwa-check: ${fails} FAILED` : 'pwa-check: all ok');
process.exit(fails ? 1 : 0);
