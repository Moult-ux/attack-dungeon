#!/usr/bin/env node
/**
 * Proof that the touch controls work, driven with real multi-touch (CDP Input.dispatchTouchEvent).
 * Not part of the game bundle. Run from the repo root:
 *
 *   node src/input/dev/touch-test.mjs [--backend webgl|webgpu] [--portrait] [--out shots/interface]
 *
 * Starts its own Vite server, taps "Jouer", then: left thumb pushes the joystick (player must move),
 * right thumb drags (camera must turn) while the left is still down, a third touch hits the jump button
 * (player must leave the ground), everything is released (input must return to neutral).
 */
import { createRequire } from 'node:module';
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d) => { const i = argv.indexOf(`--${n}`); return i < 0 ? d : argv[i + 1]; };
const backend = opt('backend', 'webgl');
const [w, h] = flag('portrait') ? [390, 844] : [844, 390];
const outDir = resolve(root, opt('out', 'shots/interface'));
mkdirSync(outDir, { recursive: true });

const server = await createServer({ root, server: { port: 5200 + Math.floor(Math.random() * 2000), strictPort: false, hmr: false }, logLevel: 'silent', clearScreen: false });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
const page = await context.newPage();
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
    mx: c.input.move.x, my: c.input.move.y, held: c.input.jumpHeld, device: c.input.lastDevice, camYaw: Math.atan2(d.x, d.z), camPitch: Math.asin(d.y) };
});

let code = 0;
try {
  await page.goto(`${base}?touch=1${backend === 'webgl' ? '&webgl=1' : ''}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180_000 });
  await sleep(1200);

  // --- real tap on the "Jouer" button
  const playBox = await page.locator('.cp-btn-play').boundingBox();
  await page.touchscreen.tap(playBox.x + playBox.width / 2, playBox.y + playBox.height / 2);
  await sleep(1200);
  let s = await state();
  check('tap on "Jouer" starts the game', s.phase === 'playing', `phase=${s.phase}`);
  check('touch layer visible', await page.evaluate(() => document.querySelector('.cp-touch').classList.contains('show')));

  const cdp = await context.newCDPSession(page);
  const touches = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...touches].map(([id, p]) => ({ x: p.x, y: p.y, id, radiusX: 12, radiusY: 12, force: 1 })) });
  const down = async (id, x, y) => { touches.set(id, { x, y }); await send('touchStart'); };
  const move = async (id, x, y, steps = 6) => {
    const p = touches.get(id), x0 = p.x, y0 = p.y;
    for (let i = 1; i <= steps; i++) { p.x = x0 + (x - x0) * i / steps; p.y = y0 + (y - y0) * i / steps; await send('touchMove'); await sleep(16); }
  };
  const upAll = async () => { touches.clear(); await send('touchEnd'); };

  // --- left thumb: joystick forward
  const jx = w * 0.2, jy = h * 0.68;
  const before = await state();
  await down(0, jx, jy);
  await move(0, jx, jy - 70);
  await sleep(1500);
  s = await state();
  const dist = Math.hypot(s.x - before.x, s.z - before.z);
  check('joystick pushes input.move forward', s.my > 0.9 && Math.abs(s.mx) < 0.2, `move=(${s.mx.toFixed(2)}, ${s.my.toFixed(2)})`);
  check('joystick moves the player', dist > 3, `${dist.toFixed(1)} m in 1.5 s`);
  check('lastDevice is touch', s.device === 'touch');
  await page.screenshot({ path: resolve(outDir, `touch-joystick-${backend}${flag('portrait') ? '-portrait' : ''}.png`) });

  // --- right thumb drags while the left stays down: camera turns, player keeps moving
  const lx = w * 0.72, ly = h * 0.4;
  const camBefore = await state();
  await down(1, lx, ly);
  await move(1, lx + 110, ly - 40, 10);
  await sleep(300);
  s = await state();
  let dyaw = s.camYaw - camBefore.camYaw; dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
  check('right-side drag turns the camera (multi-touch)', Math.abs(dyaw) > 0.3, `yaw ${dyaw.toFixed(2)} rad, pitch ${(s.camPitch - camBefore.camPitch).toFixed(2)} rad`);
  check('drag right turns right (view yaw decreases around +Y)', dyaw < 0);
  check('joystick still held during the look drag', s.my > 0.9);
  await upAll();
  await sleep(300);
  s = await state();
  check('releasing returns move to neutral', Math.abs(s.mx) < 0.01 && Math.abs(s.my) < 0.01, `move=(${s.mx.toFixed(2)}, ${s.my.toFixed(2)})`);

  // --- fingers lift independently (CDP can only lift all touches at once, so this part uses dispatched pointer events)
  const lift = await page.evaluate(async ([w, h]) => {
    const c = window.__game.ctx, canvas = c.canvas;
    const ev = (type, id, x, y) => canvas.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: id === 11 }));
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    ev('pointerdown', 11, w * 0.2, h * 0.7); ev('pointermove', 11, w * 0.2 + 60, h * 0.7);   // left thumb → right
    ev('pointerdown', 12, w * 0.75, h * 0.4); ev('pointermove', 12, w * 0.75 - 40, h * 0.4);  // right thumb looks
    await frame();
    const both = { x: c.input.move.x, y: c.input.move.y };
    ev('pointerup', 12, w * 0.75 - 40, h * 0.4);
    await frame();
    const leftOnly = { x: c.input.move.x, y: c.input.move.y };
    ev('pointerdown', 13, w * 0.3, h * 0.75);   // a second finger on the left half must not steal the stick
    ev('pointermove', 13, w * 0.3 - 80, h * 0.75);
    await frame();
    const withThird = { x: c.input.move.x, y: c.input.move.y };
    ev('pointerup', 13, w * 0.3 - 80, h * 0.75);
    ev('pointerup', 11, w * 0.2 + 60, h * 0.7);
    await frame();
    return { both, leftOnly, withThird, after: { x: c.input.move.x, y: c.input.move.y } };
  }, [w, h]);
  check('joystick right → move.x = 1', lift.both.x > 0.9 && Math.abs(lift.both.y) < 0.1, JSON.stringify(lift.both));
  check('lifting the right thumb keeps the joystick alive', lift.leftOnly.x > 0.9, JSON.stringify(lift.leftOnly));
  check('a stray second finger on the left does not steal the joystick', lift.withThird.x > 0.9, JSON.stringify(lift.withThird));
  check('lifting the left thumb stops the player', lift.after.x === 0 && lift.after.y === 0, JSON.stringify(lift.after));

  // --- jump button
  const jb = await page.locator('.cp-jump').boundingBox();
  const ground = await state();
  await down(5, jb.x + jb.width / 2, jb.y + jb.height / 2);
  await sleep(120);
  const heldState = await state();
  let maxY = ground.y, sawAir = false, sawLabel = '';
  for (let i = 0; i < 12; i++) {
    await sleep(50);
    const t = await state();
    maxY = Math.max(maxY, t.y);
    if (!t.grounded) { sawAir = true; sawLabel = await page.evaluate(() => document.querySelector('.cp-jump-label').textContent); }
    if (i === 5) await page.screenshot({ path: resolve(outDir, `touch-jump-${backend}${flag('portrait') ? '-portrait' : ''}.png`) });
  }
  check('jump button sets jumpHeld', heldState.held === true);
  check('jump button makes the player jump', sawAir && maxY - ground.y > 0.5, `rose ${(maxY - ground.y).toFixed(2)} m`);
  check('button label switches to "Planer" in the air', sawLabel === 'Planer', `label="${sawLabel}"`);
  await upAll();
  await sleep(1500);
  s = await state();
  const label = await page.evaluate(() => document.querySelector('.cp-jump-label').textContent);
  check('released: jumpHeld false, label back to "Sauter" on the ground', s.held === false && s.grounded && label === 'Sauter', `held=${s.held} grounded=${s.grounded} label="${label}"`);

  // --- pause button by touch blocks input; resume restores it
  const pb = await page.locator('.cp-pause-btn').boundingBox();
  await page.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2);
  await sleep(500);
  check('pause menu opens on tap', await page.evaluate(() => document.querySelector('.cp-pause').classList.contains('open')));
  await page.screenshot({ path: resolve(outDir, `touch-pause-${backend}${flag('portrait') ? '-portrait' : ''}.png`) });
  const rb = await page.locator('.cp-pause .cp-btn-big').boundingBox();
  await page.touchscreen.tap(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await sleep(500);
  check('"Reprendre" closes it', await page.evaluate(() => !document.querySelector('.cp-pause').classList.contains('open')));
} catch (e) {
  code = 1;
  console.log('FAILED', e.message);
}
console.log(problems.length ? `problems (${problems.length}):\n` + [...new Set(problems)].join('\n') : 'no console errors/warnings');
if (results.includes(false) || problems.length) code = 1;
await browser.close();
await server.close();
process.exit(code);
