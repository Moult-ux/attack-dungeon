// Pause menu: Esc opens it and FREEZES the simulation (timer, falling hero), quality buttons switch tiers at runtime
// without errors, sound toggle broadcasts, resume gives the controls back. Also resizes the viewport (rotation).
export default async ({ page, shot, ev, sleep, frames, info, log }) => {
  const q = new URL(page.url()).searchParams;
  const tag = q.get('tag') ?? 'pause';
  let fails = 0;
  const check = (name, ok, detail = '') => { if (!ok) fails++; log(ok ? 'PASS' : 'FAIL', name, detail); };
  await frames(8);
  // jump off the belfry and pause in mid-air
  await ev(`__game.teleport(-8, 96, 6, 0)`);
  await frames(3);
  await page.keyboard.press('Escape');
  await frames(3);
  const open = await ev(`document.querySelector('.cp-pause')?.classList.contains('open')`);
  check('Esc opens the pause menu', open === true);
  const a = await ev(`({ y: __game.ctx.player.position.y, t: __game.ctx.game.runTime, e: __game.ctx.elapsed })`);
  await frames(12);
  const b = await ev(`({ y: __game.ctx.player.position.y, t: __game.ctx.game.runTime, e: __game.ctx.elapsed })`);
  check('simulation frozen while paused (hero hangs in the air, timer stopped)', a.y === b.y && a.t === b.t && a.e === b.e, JSON.stringify([a, b]));
  await shot(`${tag}-menu`);
  // quality buttons
  const labels = await ev(`[...document.querySelectorAll('.cp-pause .cp-seg-btn')].map((b) => b.innerText.trim())`);
  log('quality buttons', JSON.stringify(labels));
  await ev(`window.__qc = []; __game.ctx.events.on('quality:changed', (e) => __qc.push(e.tier))`);
  for (let i = 0; i < labels.length; i++) {
    await page.locator('.cp-pause .cp-seg-btn').nth(i).click({ timeout: 120000 });
    await frames(6);
    const inf = await info();
    log('  clicked', labels[i], '→ tier', inf.tier, 'postFX', inf.postFX, 'pixelRatio', inf.pixelRatio, 'dc', inf.drawCalls, 'tri', inf.triangles);
  }
  const qc = await ev(`__qc`);
  check('quality:changed fired for each tier', qc.length === labels.length && new Set(qc).size === labels.length, JSON.stringify(qc));
  // sound switch
  await ev(`window.__mute = []; addEventListener('cite:mute', (e) => __mute.push(e.detail))`);
  const sw = page.locator('.cp-pause .cp-row-sound .cp-switch');
  await sw.click({ timeout: 120000 }); await frames(2); await sw.click({ timeout: 120000 }); await frames(2);
  const mute = await ev(`__mute`);
  check('sound switch broadcasts cite:mute', mute.length === 2 && mute[0] !== mute[1], JSON.stringify(mute));
  // viewport change while paused (phone rotation)
  const vp = page.viewportSize();
  await page.setViewportSize({ width: vp.height, height: vp.width });
  await frames(6);
  await shot(`${tag}-rotated`);
  const sz = await ev(`({ w: __game.ctx.canvas.width, h: __game.ctx.canvas.height, aspect: +__game.ctx.camera.aspect.toFixed(3), iw: innerWidth, ih: innerHeight })`);
  check('canvas follows the rotation', Math.abs(sz.aspect - sz.iw / sz.ih) < 0.01 && sz.w > 0, JSON.stringify(sz));
  await page.setViewportSize(vp);
  await frames(6);
  // resume
  await page.locator('.cp-pause .cp-btn-big').click({ timeout: 120000 });
  await frames(10);
  const c = await ev(`({ y: __game.ctx.player.position.y, t: __game.ctx.game.runTime, open: document.querySelector('.cp-pause').classList.contains('open') })`);
  check('resume closes the menu and the simulation runs again', !c.open && c.y < b.y && c.t > b.t, JSON.stringify(c));
  await shot(`${tag}-resumed`);
  log(fails ? `PAUSE: ${fails} FAILURE(S)` : 'PAUSE: all checks passed');
};
