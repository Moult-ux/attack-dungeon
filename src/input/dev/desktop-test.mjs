#!/usr/bin/env node
/**
 * Keyboard + mouse smoke test (not part of the game bundle). Run from the repo root:
 *
 *   node src/input/dev/desktop-test.mjs [--backend webgl|webgpu]
 *
 * Clicks "Jouer", walks with physical key codes, jumps with Space, turns the camera with the mouse
 * (captured or dragged, whichever the browser grants), opens/closes the pause menu with P and checks that
 * gameplay input is neutral while it is open, changes the quality tier and toggles the sound.
 */
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const argv = process.argv.slice(2);
const backend = argv.includes('--backend') ? argv[argv.indexOf('--backend') + 1] : 'webgl';

const server = await createServer({ root, server: { port: 5200 + Math.floor(Math.random() * 2000), strictPort: false, hmr: false }, logLevel: 'silent', clearScreen: false });
await server.listen();
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
// Headless Chromium grants pointer lock but reports garbage movement deltas while locked, so the test plays the
// part of the hosting sandbox and refuses the capture: this exercises the drag-to-look fallback instead.
await page.addInitScript(() => { HTMLCanvasElement.prototype.requestPointerLock = () => Promise.reject(new DOMException('refused', 'SecurityError')); });
const problems = [];
const NOISE = /GPU stall due to ReadPixels|Instance dropped in popErrorScope/;
page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !NOISE.test(m.text())) problems.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const sleep = (ms) => page.waitForTimeout(ms);
const state = () => page.evaluate(() => {
  const c = window.__game.ctx, d = c.camera.getWorldDirection(c.camera.position.clone());
  return { phase: c.game.phase, x: c.player.position.x, y: c.player.position.y, z: c.player.position.z, grounded: c.player.grounded,
    mx: c.input.move.x, my: c.input.move.y, held: c.input.jumpHeld, device: c.input.lastDevice, tier: c.quality.tier,
    camYaw: Math.atan2(d.x, d.z), locked: document.pointerLockElement === c.canvas, paused: document.querySelector('.cp-pause').classList.contains('open') };
});

let code = 0;
try {
  await page.goto(`${server.resolvedUrls.local[0]}?${backend === 'webgl' ? 'webgl=1' : ''}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180_000 });
  await page.evaluate(() => {
    window.__events = { mute: [], pause: [], quality: [] };
    addEventListener('cite:mute', (e) => window.__events.mute.push(e.detail));
    addEventListener('cite:pause', (e) => window.__events.pause.push(e.detail));
    window.__game.ctx.events.on('quality:changed', (e) => window.__events.quality.push(e.tier));
  });
  await sleep(1000);
  await page.click('.cp-btn-play', { force: true }); // the button pulses, so skip Playwright's stability wait
  await sleep(1000);
  let s = await state();
  check('click on "Jouer" starts the game', s.phase === 'playing');
  check('refused mouse capture is survived (drag-to-look fallback)', !s.locked);

  // --- keyboard: physical codes
  const a = await state();
  await page.keyboard.down('KeyW'); await sleep(900);
  s = await state();
  check('KeyW moves forward', s.my === 1 && Math.hypot(s.x - a.x, s.z - a.z) > 0.5, `move.y=${s.my}, ${Math.hypot(s.x - a.x, s.z - a.z).toFixed(1)} m`);
  await page.keyboard.down('KeyD'); await sleep(150);
  s = await state();
  check('diagonal is normalised', Math.abs(Math.hypot(s.mx, s.my) - 1) < 1e-3, `|move|=${Math.hypot(s.mx, s.my).toFixed(3)}`);
  await page.keyboard.up('KeyW'); await page.keyboard.up('KeyD');
  await page.keyboard.down('ArrowLeft'); await sleep(150);
  s = await state();
  check('arrow keys move too', s.mx === -1, `move.x=${s.mx}`);
  await page.keyboard.up('ArrowLeft');
  const g = await state();
  await page.keyboard.down('Space');
  let maxY = g.y; for (let i = 0; i < 8; i++) { await sleep(60); maxY = Math.max(maxY, (await state()).y); }
  await page.keyboard.up('Space');
  check('Space jumps', maxY - g.y > 0.5, `rose ${(maxY - g.y).toFixed(2)} m`);
  check('page did not scroll', await page.evaluate(() => scrollY === 0 && scrollX === 0));

  // --- mouse look (captured: plain moves; otherwise: drag with the button held)
  s = await state();
  const c0 = s.camYaw;
  await page.mouse.move(640, 360);
  if (!s.locked) await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(640 + i * 15, 360); await sleep(16); }
  if (!s.locked) await page.mouse.up();
  await sleep(200);
  s = await state();
  let dyaw = s.camYaw - c0; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
  check('mouse turns the camera, right = turn right', dyaw < -0.2, `yaw ${dyaw.toFixed(2)} rad for 150 px`);

  // --- pause with P: input goes neutral, events fire
  await page.keyboard.down('KeyW'); await sleep(100);
  await page.keyboard.press('KeyP'); await sleep(400);
  s = await state();
  check('P opens the pause menu', s.paused);
  check('input is neutral while paused (W still held)', s.mx === 0 && s.my === 0 && !s.held);
  await page.click('.cp-seg-btn:nth-child(1)'); await sleep(200);
  s = await state();
  const ev = await page.evaluate(() => window.__events);
  check('quality button applies the tier and emits quality:changed', s.tier === 'low' && ev.quality.at(-1) === 'low', `tier=${s.tier}`);
  await page.click('.cp-row-sound .cp-switch'); await sleep(100);
  check('sound switch dispatches cite:mute(true)', (await page.evaluate(() => window.__events.mute)).at(-1) === true);
  await page.click('.cp-row-sound .cp-switch'); await sleep(100);
  check('…and cite:mute(false) when switched back', (await page.evaluate(() => window.__events.mute)).at(-1) === false);
  await page.keyboard.press('KeyP'); await sleep(400);
  s = await state();
  check('P closes it, held key works again', !s.paused && s.my === 1, `move.y=${s.my}`);
  check('cite:pause events', JSON.stringify((await page.evaluate(() => window.__events.pause))) === '[true,false]');
  await page.keyboard.up('KeyW');

  // --- fall / respawn fade, win screen
  await page.evaluate(() => window.__game.ctx.events.emit('player:fall', {})); await sleep(1300);
  check('white-out on player:fall', await page.evaluate(() => getComputedStyle(document.querySelector('.cp-fade')).opacity > 0.9));
  await page.evaluate(() => window.__game.ctx.events.emit('player:respawn', { island: 'citadel' })); await sleep(1200);
  check('fades back on player:respawn', await page.evaluate(() => getComputedStyle(document.querySelector('.cp-fade')).opacity < 0.05));
  await page.evaluate(() => window.__game.ctx.events.emit('game:win', { time: 83.2 })); await sleep(1600);
  check('win card opens with the time', await page.evaluate(() => document.querySelector('.cp-win').classList.contains('open') && document.querySelector('.cp-win-time').textContent === '1:23,2'));
  await page.click('.cp-win .cp-btn-blue'); await sleep(400);
  check('"Admirer la vue" dismisses it', await page.evaluate(() => !document.querySelector('.cp-win').classList.contains('open')));
} catch (e) {
  code = 1;
  console.log('FAILED', e.message);
}
console.log(problems.length ? `problems (${problems.length}):\n` + [...new Set(problems)].join('\n') : 'no console errors/warnings');
if (results.includes(false) || problems.length) code = 1;
await browser.close();
await server.close();
process.exit(code);
