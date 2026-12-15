#!/usr/bin/env node
/**
 * Screenshot / smoke-test tool. Starts its own Vite server on a free port, opens the game in headless
 * Chromium (software GPU — slow but faithful), runs optional JS, saves PNG(s), prints console errors + stats.
 *
 *   node tools/shot.mjs --out shots/a.png [options]
 *
 *   --backend webgl|webgpu     default webgl (adds ?webgl=1). webgpu uses the SwiftShader WebGPU adapter.
 *   --device desktop|mobile|portrait   desktop 1280x720 · mobile 844x390 touch · portrait 390x844 touch
 *   --size WxH                 override viewport size
 *   --params "q=low&x=1"       extra URL params (q=low|medium|high, touch=1)
 *   --title                    keep the title screen (default: __game.start() is called)
 *   --eval "js"                run in the page after start (e.g. "__game.teleport(0,90,-8); __game.setTimeOfDay(1)")
 *   --cam "px,py,pz,tx,ty,tz"  fixed camera (shortcut for __game.cam)
 *   --wait ms                  settle time after eval before the screenshot (default 2500)
 *   --keys "KeyW:1500,Space:200"   hold keys in sequence (code:ms) before the screenshot
 *   --burst n --every ms       take n screenshots (out-0.png, out-1.png…) spaced by ms
 *   --dist                     test the production build (dist/) instead of the dev server
 *   --outdir dir               with --dist: serve another build directory (e.g. dist-artifact)
 *   --dsf n                    device scale factor (default 1)
 *   --script file.mjs          run a scenario instead of the single screenshot: the file default-exports
 *                              async ({ page, shot(name), info(), sleep(ms), frames(n), ev(js), log, out, dir }) => {…}
 *                              (shot() saves <dir>/<name>.png). Used for playthroughs and input tests.
 */
import { createRequire } from 'node:module';
import { createServer, preview } from 'vite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Playwright is pre-installed globally (resolved through NODE_PATH, which only CommonJS require honours).
const { chromium } = createRequire(import.meta.url)('playwright');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i < 0 ? def : (argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? true : argv[i + 1]); };
const out = resolve(root, opt('out', 'shots/shot.png'));
const backend = opt('backend', 'webgl');
const device = opt('device', 'desktop');
const wait = +opt('wait', 2500);
const sizes = { desktop: [1280, 720], mobile: [844, 390], portrait: [390, 844] };
const [w, h] = opt('size') ? String(opt('size')).split('x').map(Number) : sizes[device] ?? sizes.desktop;
const touch = device !== 'desktop';

// Chromium refuses a few ports in this range (X11 6000, SANE 6566, IRC 6665-6669, 6697) with ERR_UNSAFE_PORT.
let port = 5200 + Math.floor(Math.random() * 2000);
if (port === 6000 || port === 6566 || (port >= 6665 && port <= 6669) || port === 6697) port += 40;
const server = opt('dist')
  ? await preview({ root, build: { outDir: opt('outdir', 'dist') }, preview: { port, strictPort: false }, logLevel: 'silent' })
  : await createServer({ root, server: { port, strictPort: false, hmr: false }, logLevel: 'silent', clearScreen: false });
if (!opt('dist')) await server.listen();
const base = (server.resolvedUrls?.local?.[0] ?? `http://localhost:${port}/`);

const browser = await chromium.launch({
  // These exact flags matter: with --use-angle=swiftshader the WebGPU device is lost at the first canvas present (blank screenshots).
  args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--use-angle=vulkan', '--use-vulkan=swiftshader', '--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan', '--use-webgpu-adapter=swiftshader'],
});
const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: +opt('dsf', 1), hasTouch: touch, isMobile: touch });
const page = await context.newPage();
const problems = [];
// Software-GPU noise that says nothing about the game.
const NOISE = /GPU stall due to ReadPixels|GL Driver Message \(OpenGL, Performance/;
page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !NOISE.test(m.text())) problems.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => { if (!NOISE.test(e.message)) problems.push(`[pageerror] ${e.message}`); });
page.on('requestfailed', (r) => problems.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`));
page.on('response', (r) => { if (r.status() >= 400) problems.push(`[http ${r.status()}] ${r.url()}`); });
// The game must be self-contained (strict CSP in the host iframe): any request leaving the page's origin, and any
// WebAssembly, is a failure.
const requests = { total: 0, bytes: 0 };
page.on('request', (r) => {
  requests.total++;
  const u = r.url();
  if (/^(data|blob):/.test(u)) return;
  if (!u.startsWith(new URL(base).origin)) problems.push(`[external request] ${u}`);
  if (/\.wasm(\?|$)/.test(u)) problems.push(`[wasm request] ${u}`);
});
await page.addInitScript(() => {
  const W = window.WebAssembly;
  if (!W) return;
  for (const k of ['instantiate', 'instantiateStreaming', 'compile', 'compileStreaming']) {
    const orig = W[k];
    if (typeof orig === 'function') W[k] = function (...a) { console.error('WebAssembly.' + k + ' was called'); return orig.apply(this, a); };
  }
});

const params = new URLSearchParams(opt('params', '') === true ? '' : opt('params', ''));
if (backend === 'webgl') params.set('webgl', '1');
if (touch) params.set('touch', '1');
// One frame at a time: without this the page queues frames far faster than the software GPU draws them.
if (!params.has('sync')) params.set('sync', '1');
let code = 0;
try {
  const t0 = Date.now();
  await page.goto(`${base}?${params}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180_000 });
  const loadMs = Date.now() - t0;
  if (!opt('title')) await page.evaluate(() => window.__game.start());
  if (opt('cam')) await page.evaluate((c) => window.__game.cam(...c), String(opt('cam')).split(',').map(Number));
  if (opt('eval')) await page.evaluate(String(opt('eval')));
  if (opt('keys')) {
    for (const part of String(opt('keys')).split(',')) {
      const [key, ms] = part.split(':');
      await page.keyboard.down(key); await page.waitForTimeout(+ms || 200); await page.keyboard.up(key);
    }
  }
  mkdirSync(dirname(out), { recursive: true });
  if (opt('script')) {
    const mod = await import(pathToFileURL(resolve(process.cwd(), String(opt('script')))).href);
    const dir = dirname(out);
    await mod.default({
      page, out, dir, context,
      log: (...a) => console.log(...a),
      sleep: (ms) => page.waitForTimeout(ms),
      /** Wait until the game has drawn `n` more frames. */
      frames: async (n) => { const f0 = await page.evaluate(() => window.__game.frame); await page.waitForFunction(([f, k]) => window.__game.frame >= f + k, [f0, n], { timeout: 600_000, polling: 50 }); },
      ev: (js) => page.evaluate(js),
      info: () => page.evaluate(() => window.__game.info()),
      shot: async (name) => { const f = resolve(dir, name + '.png'); await page.screenshot({ path: f, timeout: 180000 }); console.log('saved', f); return f; },
    });
  }
  await page.waitForTimeout(opt('script') ? 0 : wait);
  const burst = +opt('burst', 1), every = +opt('every', 500);
  for (let i = 0; i < (opt('script') ? 0 : burst); i++) {
    const file = burst > 1 ? out.replace(/\.png$/, `-${i}.png`) : out;
    await page.screenshot({ path: file, timeout: 180000 });
    console.log('saved', file);
    if (i < burst - 1) await page.waitForTimeout(every);
  }
  // Rough frame time under software rendering (NOT representative of real devices; use draw calls/triangles as the budget).
  const frameMs = await page.evaluate(() => new Promise((res) => { let n = 0; const t = performance.now(); const f = () => (++n === 5 ? res((performance.now() - t) / 5) : requestAnimationFrame(f)); requestAnimationFrame(f); }));
  console.log('info', JSON.stringify({ loadMs, swiftshaderFrameMs: Math.round(frameMs), viewport: `${w}x${h}`, ...(await page.evaluate(() => window.__game.info())) }));
} catch (e) {
  code = 1;
  console.log('FAILED', e.message);
  try { await page.screenshot({ path: out.replace(/\.png$/, '-failed.png') }); console.log('saved', out.replace(/\.png$/, '-failed.png')); } catch {}
}
console.log('requests', requests.total, '(all same-origin unless listed below)');
console.log(problems.length ? `problems (${problems.length}):\n` + [...new Set(problems)].slice(0, 40).join('\n') : 'no console errors/warnings');
// Do not wait for graceful shutdowns: the software GPU process can take a minute to exit.
setTimeout(() => process.exit(code), 3000).unref?.();
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 2500))]);
process.exit(code);
