#!/usr/bin/env node
/**
 * Checks the installable app (PWA) of the production build: run `npm run build` first, then
 *
 *   node tools/pwa-check.mjs
 *
 *  1. online: the page installs its service worker, which stores every file of the build; Chrome finds the app installable;
 *  2. offline (the web server is STOPPED): the game still opens, in the Cité and in the zombie world;
 *  3. update: a new version is put online; it downloads in the background, and applies at the next launch, alone in the cache.
 * Leaves dist/ as it found it.
 */
import { createRequire } from 'node:module';
import { preview } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const port = 7300 + Math.floor(Math.random() * 500);
const serve = () => preview({ root, build: { outDir: 'dist' }, preview: { port, strictPort: true }, logLevel: 'silent' });
const base = `http://localhost:${port}/`;

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails++; };

let server = await serve();
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 1024, height: 640 } });
const page = await context.newPage();
const problems = [];
page.on('requestfailed', (r) => problems.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`[console] ${m.text()}`); });

const ready = () => page.waitForFunction(() => (window).__game?.ready === true, null, { timeout: 120000 });
const files = JSON.parse(/const FILES = (\[.*\]);/.exec(readFileSync(resolve(dist, 'sw.js'), 'utf8'))[1]);
const cacheState = () => page.evaluate(async () => {
  const keys = await caches.keys();
  const out = {};
  for (const k of keys) out[k] = (await (await caches.open(k)).keys()).length;
  return out;
});

try {
  // 1 — online, first visit
  let t = Date.now();
  await page.goto(base + '?webgl=1');
  await ready();
  console.log(`  first load (online): ${Date.now() - t} ms`);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60000 });
  await page.waitForFunction(async (n) => {
    const k = await caches.keys();
    return k.length === 1 && (await (await caches.open(k[0])).keys()).length === n;
  }, files.length, { timeout: 60000, polling: 500 });
  const c1 = await cacheState();
  ok(Object.values(c1)[0] === files.length, `service worker stored all ${files.length} files (${JSON.stringify(c1)})`);
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors: errors = [] } = await cdp.send('Page.getInstallabilityErrors');
  ok(errors.length === 0, `Chrome finds the app installable${errors.length ? ': ' + JSON.stringify(errors) : ''}`);
  const man = await cdp.send('Page.getAppManifest');
  ok(!man.errors?.length && /La Cité Perchée/.test(man.data ?? ''), 'manifest read without errors');

  // 2 — offline: the server is gone
  await server.close();
  for (const [label, q] of [['Cité', '?webgl=1'], ['zombies', '?webgl=1&monde=zombies']]) {
    problems.length = 0;
    t = Date.now();
    await page.goto(base + q);
    await ready();
    const world = await page.evaluate(() => !!(window).__zombies);
    ok(world === (label === 'zombies'), `offline: the ${label} world opens (${Date.now() - t} ms)`);
    ok(problems.length === 0, `offline ${label}: no errors${problems.length ? ' ' + problems.join(' | ') : ''}`);
  }

  // 3 — a new version goes online
  const html = readFileSync(resolve(dist, 'index.html'), 'utf8'), sw = readFileSync(resolve(dist, 'sw.js'), 'utf8');
  try {
    writeFileSync(resolve(dist, 'index.html'), html.replace('</head>', '<meta name="pwa-check" content="v2">\n</head>'));
    writeFileSync(resolve(dist, 'sw.js'), sw.replace(/const CACHE = 'cite-perchee-[^']+'/, "const CACHE = 'cite-perchee-pwacheck2'"));
    server = await serve();
    await page.goto(base + '?webgl=1');
    await ready();
    ok(!(await page.$('meta[name=pwa-check]')), 'online again: the running game is still the cached version (no reload mid-game)');
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
    await page.waitForFunction(() => navigator.serviceWorker.getRegistration().then((r) => !!r?.waiting), null, { timeout: 60000, polling: 500 });
    ok(true, 'the new version downloaded in the background and waits');
    const navs = [];
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) navs.push(f.url()); });
    await page.goto(base + '?webgl=1');
    await page.waitForFunction(() => !!document.querySelector('meta[name=pwa-check]'), null, { timeout: 60000 });
    await ready();
    ok(true, `next launch runs the new version (${navs.length} navigation(s))`);
    const c3 = await cacheState();
    ok(Object.keys(c3).length === 1 && c3['cite-perchee-pwacheck2'] === files.length, `old cache removed (${JSON.stringify(c3)})`);
  } finally {
    writeFileSync(resolve(dist, 'index.html'), html);
    writeFileSync(resolve(dist, 'sw.js'), sw);
  }
} catch (e) {
  ok(false, String(e?.stack ?? e) + '\n  ' + problems.join('\n  ') + '\n  boot: ' + (await page.textContent('#boot-text').catch(() => '?')));
} finally {
  await browser.close();
  await server.close().catch(() => {});
}
console.log(fails ? `pwa-check: ${fails} FAILED` : 'pwa-check: all ok');
process.exit(fails ? 1 : 0);
