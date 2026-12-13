// Real-input traversal: the hero is driven ONLY through keyboard events (keydown/keyup on window, the path the
// input module listens to), steered by a small closed-loop bot running in the page.
//   spawn → run round the fountain → tower updraft → ride to the belfry platform → land → pick c_tower →
//   run out of the +Z opening, jump, open the glider → glide to the watch island (or market with dest=market) → land.
// Then: walk off the edge → fall into the clouds → respawn.
//   node tools/shot.mjs --script tools/scenarios/play.mjs --out shots/integration/play/x.png --size 640x360 --params "q=low&tag=gl"
const BOT = `
(() => {
  const g = window.__game, P = window.__player, ctx = g.ctx;
  const keys = new Set();
  const set = (code, on) => {
    if (on === keys.has(code)) return;
    on ? keys.add(code) : keys.delete(code);
    window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code === 'Space' ? ' ' : code.slice(3).toLowerCase(), bubbles: true, cancelable: true }));
  };
  const release = () => { for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD']) set(k, false); };
  // camera-relative keys that move the hero toward world (tx, tz)
  const steer = (tx, tz) => {
    const p = ctx.player.position; let dx = tx - p.x, dz = tz - p.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const yaw = P.rig.yaw, s = Math.sin(yaw), c = Math.cos(yaw);
    const my = -(s * dx + c * dz), mx = c * dx - s * dz;
    set('KeyW', my > 0.38); set('KeyS', my < -0.38); set('KeyD', mx > 0.38); set('KeyA', mx < -0.38);
    return l;
  };
  const dist = (x, z) => Math.hypot(ctx.player.position.x - x, ctx.player.position.z - z);
  const bot = { log: [], events: [], state: 'idle', done: false, failed: null, frames: 0, t0: 0, tapUntil: -1, plan: [], i: 0 };
  for (const e of ['player:jump', 'player:land', 'player:glide', 'player:updraft', 'player:fall', 'player:respawn', 'crystal:collected'])
    ctx.events.on(e, (d) => bot.events.push([+ctx.elapsed.toFixed(2), e, e === 'player:glide' ? d.on : e === 'crystal:collected' ? d.id : e === 'player:respawn' ? d.island : e === 'player:updraft' ? d.id : '']));
  const tap = () => { set('Space', true); bot.tapUntil = bot.frames + 3; };
  bot.run = (plan) => { bot.plan = plan; bot.i = 0; bot.done = false; bot.failed = null; bot.t0 = ctx.elapsed; bot.stepT = ctx.elapsed; };
  const next = () => { const s = bot.plan[bot.i]; bot.log.push([+ctx.elapsed.toFixed(2), s.name || s.do, ctx.player.position.toArray().map((v) => +v.toFixed(1)).join(',')]); bot.i++; bot.stepT = ctx.elapsed; bot.sub = 0; };
  const tick = () => {
    requestAnimationFrame(tick);
    bot.frames++;
    if (bot.tapUntil >= 0 && bot.frames >= bot.tapUntil) { set('Space', false); bot.tapUntil = -1; }
    if (bot.done || bot.i >= bot.plan.length) { if (!bot.done && bot.plan.length) { bot.done = true; release(); } return; }
    const s = bot.plan[bot.i], p = ctx.player;
    if (ctx.elapsed - bot.stepT > (s.timeout || 40)) { bot.failed = 'timeout in step ' + bot.i + ' ' + (s.name || s.do) + ' at ' + p.position.toArray().map((v) => +v.toFixed(1)); bot.done = true; release(); return; }
    switch (s.do) {
      case 'goto': if (steer(s.x, s.z) < (s.tol || 1)) next(); break;
      case 'gotoUntil': steer(s.x, s.z); if (s.until(p)) next(); break;
      case 'wait': release(); if (s.until(p)) next(); break;
      case 'tap': tap(); next(); break;
      case 'sleep': if (ctx.elapsed - bot.stepT > s.t) next(); break;
      case 'keepSleep': steer(s.x, s.z); if (ctx.elapsed - bot.stepT > s.t) next(); break;
      case 'land': {
        // glide toward the target, float when above it, come back if drifting past
        const d = dist(s.x, s.z);
        if (p.grounded) { release(); next(); break; }
        if (d > (s.r || 2.2)) steer(s.x, s.z); else release();
        break;
      }
    }
  };
  requestAnimationFrame(tick);
  window.__bot = bot;
})();
`;

export default async ({ page, shot, ev, sleep, info, log }) => {
  const q = new URL(page.url()).searchParams;
  const tag = q.get('tag') ?? 'play';
  const dest = q.get('dest') ?? 'watch';
  await ev(BOT);
  const target = dest === 'market' ? [64, -20] : [48, 42];
  const waitBot = async (label, shots = []) => {
    let k = 0;
    for (;;) {
      const s = await ev(`({ done: __bot.done, failed: __bot.failed, i: __bot.i, st: __player.state() })`);
      for (const sh of shots) if (!sh.taken && sh.when(s)) { sh.taken = true; await shot(`${tag}-${sh.name}`); }
      if (s.done) { log(label, s.failed ? 'FAILED: ' + s.failed : 'ok', JSON.stringify(s.st)); return !s.failed; }
      if (++k % 20 === 0) log('  …', label, 'step', s.i, JSON.stringify(s.st.p), s.st.grounded ? 'ground' : s.st.gliding ? 'glide' : 'air');
      await sleep(500);
    }
  };
  await sleep(1500);
  await shot(`${tag}-0-spawn`);

  // ---- leg 1: spawn → updraft → belfry platform → crystal
  await ev(`__bot.run([
    { do: 'goto', name: 'east of fountain', x: 6.6, z: 3, tol: 1.2 },
    { do: 'goto', name: 'updraft approach', x: 3.6, z: -6.4, tol: 1.0 },
    { do: 'gotoUntil', name: 'enter updraft', x: 0.6, z: -8, until: (p) => p.inUpdraft, timeout: 12 },
    { do: 'wait', name: 'ride updraft', until: (p) => p.position.y > 92.2, timeout: 25 },
    { do: 'gotoUntil', name: 'over the platform', x: -8, z: -8, until: (p) => Math.hypot(p.position.x + 8, p.position.z + 8) < 3.2 || p.grounded, timeout: 20 },
    { do: 'wait', name: 'touch down', until: (p) => p.grounded, timeout: 20 },
    { do: 'gotoUntil', name: 'take c_tower', x: -8, z: -8, until: () => __game.ctx.game.collected.has('c_tower'), timeout: 12 },
  ])`);
  const ok1 = await waitBot('leg1 spawn→belfry', [
    { name: '1-updraft', when: (s) => s.st.inUpdraft && s.st.p[1] > 70 },
    { name: '2-platform', when: (s) => s.st.grounded && s.st.p[1] > 89 },
  ]);
  log('events', JSON.stringify(await ev(`__bot.events`)));
  log('botlog', JSON.stringify(await ev(`__bot.log`)));
  await shot(`${tag}-3-belfry-crystal`);
  if (!ok1) return;

  // ---- leg 2: off the platform, glide to the destination island
  const exit = dest === 'market' ? { gx: -3.2, gz: -8, ox: 1.2, oz: -8 } : { gx: -8, gz: -3.2, ox: -8, oz: 1.5 };
  await ev(`__bot.events.length = 0; __bot.log.length = 0; __bot.run([
    { do: 'goto', name: 'opening', x: ${exit.gx}, z: ${exit.gz}, tol: 0.9 },
    { do: 'gotoUntil', name: 'run off the edge', x: ${exit.ox + (exit.ox - exit.gx) * 4}, z: ${exit.oz + (exit.oz - exit.gz) * 4}, until: (p) => !p.grounded && p.position.y < 89.6, timeout: 10 },
    { do: 'tap', name: 'open glider' },
    { do: 'keepSleep', name: 'settle', x: ${target[0]}, z: ${target[1]}, t: 0.4 },
    { do: 'land', name: 'glide and land', x: ${target[0]}, z: ${target[1]}, r: 2.0, timeout: 60 },
    { do: 'sleep', t: 0.5 },
  ])`);
  const ok2 = await waitBot(`leg2 belfry→${dest}`, [
    { name: '4-glide-a', when: (s) => s.st.gliding && s.st.p[1] < 88 },
    { name: '5-glide-b', when: (s) => s.st.gliding && s.st.p[1] < 82 },
    { name: '6-glide-c', when: (s) => s.st.gliding && s.st.p[1] < 76 },
  ]);
  log('events', JSON.stringify(await ev(`__bot.events`)));
  log('botlog', JSON.stringify(await ev(`__bot.log`)));
  await shot(`${tag}-7-landed`);
  const i2 = await info();
  log('landed', JSON.stringify(i2.player));
  if (!ok2) return;

  // ---- leg 3: walk off the edge, fall, respawn
  const away = dest === 'market' ? [64 + 40, -20 - 40] : [48 + 40, 42 + 40];
  await ev(`__bot.events.length = 0; __bot.log.length = 0; __bot.run([
    { do: 'gotoUntil', name: 'walk off', x: ${away[0]}, z: ${away[1]}, until: (p) => p.position.y < ${dest === 'market' ? 45 : 60}, timeout: 20 },
    { do: 'wait', name: 'fall', until: () => __bot.events.some((e) => e[1] === 'player:fall'), timeout: 20 },
    { do: 'wait', name: 'respawn', until: () => __bot.events.some((e) => e[1] === 'player:respawn'), timeout: 10 },
    { do: 'sleep', t: 1.2 },
  ])`);
  await waitBot('leg3 fall→respawn', [{ name: '8-falling', when: (s) => s.st.p[1] < 30 || s.st.dead }]);
  log('events', JSON.stringify(await ev(`__bot.events`)));
  await shot(`${tag}-9-respawned`);
  log('after respawn', JSON.stringify((await info()).player));
};
