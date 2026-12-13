// A small closed-loop bot that plays through the REAL input path: it only dispatches keyboard events on window
// (what src/input listens to) and reads the game state to decide which keys to hold. Injected into the page.
//   __bot.run([{ do: 'goto', x, z, tol }, { do: 'gotoUntil', x, z, until: (p) => … }, { do: 'wait', until }, { do: 'tap' },
//              { do: 'jump' }, { do: 'ensureGlide' }, { do: 'land', x, z, r, until? }, { do: 'sleep', t }, …])
export const BOT = `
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
      case 'jump': set('Space', true); bot.tapUntil = bot.frames + (s.hold || 12); next(); break;
      case 'sleep': if (ctx.elapsed - bot.stepT > s.t) next(); break;
      case 'keepSleep': steer(s.x, s.z); if (ctx.elapsed - bot.stepT > s.t) next(); break;
      case 'ensureGlide': if (p.gliding) next(); else if (!p.grounded && p.velocity.y < -1 && bot.tapUntil < 0 && bot.frames % 6 === 0) tap(); break;
      case 'land': {
        // glide toward the target, float when above it, come back if drifting past
        const d = dist(s.x, s.z);
        if (s.until ? s.until(p) : p.grounded) { release(); next(); break; }
        if (d > (s.r || 2.2)) steer(s.x, s.z); else release();
        break;
      }
    }
  };
  requestAnimationFrame(tick);
  window.__bot = bot;
})();
`;
