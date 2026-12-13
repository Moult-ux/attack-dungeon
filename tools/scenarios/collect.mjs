// Full playthrough, teleport-assisted: checks every crystal is reachable (not buried, standable ground under the
// grounded ones), collects 11 by teleport, walks into the 12th with the keyboard, watches the finale, the win card
// and "Admirer la vue".
//   node tools/shot.mjs --script tools/scenarios/collect.mjs --out shots/integration/run/x.png --params "tag=gl"
export default async ({ page, shot, ev, sleep, frames, info, log }) => {
  const q = new URL(page.url()).searchParams;
  const tag = q.get('tag') ?? 'run';
  const shots = q.get('shots') !== '0';
  await sleep(1200);

  // ---- static checks through the collision world
  const report = await ev(`(() => {
    const ctx = __game.ctx, T = ctx.player.position.constructor, out = [];
    const dirs = [[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]];
    for (const c of ctx.level.crystals) {
      const o = new T(...c.position);
      const d = dirs.map((v) => { const h = ctx.collision.raycast(o, new T(...v), 30); return h ? +h.distance.toFixed(2) : null; });
      const side = Math.min(...d.slice(0, 5).map((x) => x ?? 99));
      out.push({ id: c.id, air: c.airborne, groundBelow: d[5], nearestSideOrCeiling: side });
    }
    const ups = ctx.level.updrafts.map((u) => {
      // anything solid inside the column?
      let block = null;
      for (let a = 0; a < 8; a++) for (const r of [0, u.radius * 0.6]) {
        const x = u.base[0] + Math.cos(a * Math.PI / 4) * r, z = u.base[2] + Math.sin(a * Math.PI / 4) * r;
        const h = ctx.collision.raycast(new T(x, u.base[1] + u.height, z), new T(0, -1, 0), u.height - 0.6);
        if (h) block = { x: +x.toFixed(1), z: +z.toFixed(1), y: +h.point.y.toFixed(1) };
      }
      const g = ctx.collision.raycast(new T(u.base[0], u.base[1] + 1, u.base[2]), new T(0, -1, 0), 5);
      return { id: u.id, groundBelowBase: g ? +(g.distance - 1).toFixed(2) : null, blockedAt: block };
    });
    return { crystals: out, updrafts: ups };
  })()`);
  let bad = 0;
  for (const c of report.crystals) {
    const okGround = c.air ? (c.groundBelow === null || c.groundBelow > 4) : (c.groundBelow !== null && c.groundBelow > 0.9 && c.groundBelow < 1.9);
    const okClear = c.nearestSideOrCeiling > 1.0;
    if (!okGround || !okClear) bad++;
    log('crystal', c.id, c.air ? 'air' : 'ground', 'below', c.groundBelow, 'clear', c.nearestSideOrCeiling, okGround && okClear ? 'ok' : 'PROBLEM');
  }
  for (const u of report.updrafts) { if (u.blockedAt || u.groundBelowBase === null || Math.abs(u.groundBelowBase) > 0.3) bad++; log('updraft', JSON.stringify(u)); }
  log('static checks:', bad ? `${bad} PROBLEM(S)` : 'all ok');

  // ---- collect 11 by teleport (c_plaza kept for last)
  const ids = await ev(`__game.ctx.level.crystals.map((c) => c.id)`);
  const events = [];
  await ev(`window.__ev = []; for (const e of ['crystal:collected', 'game:win']) __game.ctx.events.on(e, (d) => __ev.push([e, d.id ?? d.time, +__game.ctx.env.timeOfDayTarget.toFixed(2)]))`);
  for (const id of ids) {
    if (id === 'c_plaza') continue;
    const before = (await info()).collected;
    // 1.9 m short of the crystal (along the bridge for the one on the deck), facing it; airborne ones: straight onto them
    await ev(`(() => {
      const c = __game.ctx.level.crystals.find((c) => c.id === '${id}');
      let dx = 1, dz = 0;
      if (c.id === 'c_bridge') { const b = __game.ctx.level.bridges[0]; dx = b.from[0] - b.to[0]; dz = b.from[2] - b.to[2]; const l = Math.hypot(dx, dz); dx /= l; dz /= l; }
      const k = c.airborne ? 0 : 1.9;
      __game.teleport(c.position[0] + dx * k, c.position[1] + (c.airborne ? -0.9 : -1.25 + (c.id === 'c_bridge' ? 0.5 : 0)), c.position[2] + dz * k, Math.atan2(-dx, -dz));
    })()`);
    await frames(3);
    // walk the last 2.6 m with the keyboard (airborne ones: fall through, the swept test must still catch them)
    const pre = await info();
    if (pre.collected === before) {
      await page.keyboard.down('KeyW');
      for (let k = 0; k < 40 && (await info()).collected === before; k++) await frames(1);
      await page.keyboard.up('KeyW');
    }
    const i = await info();
    log('collect', id, i.collected === before + 1 ? 'ok' : 'MISSED', `${i.collected}/12`, 'target tod', await ev(`+__game.ctx.env.timeOfDayTarget.toFixed(2)`), JSON.stringify(pre.player.p), pre.player.grounded ? 'grounded' : 'air');
    if (shots && (id === 'c_tower' || id === 'c_mage' || id === 'c_air_watch')) await shot(`${tag}-pick-${id}`);
  }
  // ---- 11/12: golden hour at the plaza
  await ev(`__game.teleport(6, 60.05, 14, ${Math.atan2(-14, -22)})`);
  await frames(70);
  log('11/12', JSON.stringify(await info()));
  if (shots) await shot(`${tag}-11of12-golden`);

  // ---- the 12th with real input
  await ev(`__game.teleport(5.6, 60.05, 12.5, Math.PI)`);
  await frames(4);
  await page.keyboard.down('KeyW');
  for (let k = 0; k < 60 && (await info()).collected < 12; k++) await frames(1);
  await page.keyboard.up('KeyW');
  await frames(3);
  if (shots) await shot(`${tag}-pick-last`);
  log('12/12', JSON.stringify(await info()));
  // ---- finale: a few frames, then the win card
  let n = 0;
  for (let k = 0; k < 60; k++) {
    const i = await info();
    if (i.phase === 'won') break;
    if (shots && k % 7 === 3 && n < 6) await shot(`${tag}-finale-${n++}`);
    await frames(6);
  }
  log('events', JSON.stringify(await ev(`__ev`)));
  const won = await info();
  log('phase', won.phase, 'runTime', await ev(`+__game.ctx.game.runTime.toFixed(1)`), 'tod', won.timeOfDay);
  await frames(35);
  if (shots) await shot(`${tag}-win-card`);
  const card = await ev(`(() => { const el = document.querySelector('.cp-win'); return el ? { cls: el.className, text: el.innerText.replace(/\\s+/g, ' ').slice(0, 200) } : null; })()`);
  log('win card', JSON.stringify(card));
  // "Admirer la vue"
  const btns = await ev(`[...document.querySelectorAll('.cp-win button')].map((b) => b.innerText.trim())`);
  log('win buttons', JSON.stringify(btns));
  const admire = page.locator('.cp-win button', { hasText: /Admirer/i });
  if (await admire.count()) {
    await admire.first().click({ timeout: 60000 }).catch((e) => log('admire click failed', e.message.split('\n')[0]));
    await frames(25);
    if (shots) await shot(`${tag}-admire`);
    await ev(`__game.cam(70, 78, 62, -4, 80, -6)`);
    await frames(8);
    if (shots) await shot(`${tag}-admire-wide`);
    await ev(`__game.cam()`);
  }
  log('final', JSON.stringify(await info()));
};
