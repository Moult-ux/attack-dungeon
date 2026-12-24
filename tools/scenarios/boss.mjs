// Cornéclair, the boss of both zombie worlds (src/zombies/boss/) — through the real game loop, in `?monde=zombies` or
// `?monde=arene` (the same file checks both; a part that needs the other world is skipped).
// Most parts run the loop by hand on a fake clock without drawing (`sim`), so minutes of game take seconds.
// Parts (env BOSS_PARTS, comma separated; default: all but `duree`, `hud`, `budget` and `beaute`):
//   vagues    when he comes: last wave of the night / waves 10, 20, 30 of the arena; the giant keeps 5, 15, 25; health
//   arrivee   entrance (nobody hurt, he cannot be hit), event, bar with his name
//   griffe    the claw: hits a hero who stays, misses one who steps back, misses one who runs round him
//   eclairs   the lightning: hits a hero who stays, misses one who leaves the circles; lights a barrel (arena)
//   colere    below 35 % of his health: angry once, faster
//   coince    he always reaches the hero (graves, dais, houses, other islands, watchtower) and never leaves the ground
//   fin       wave not won before he is beaten; defeat, coins; night won / arena goes on
//   mort      the hero loses while he is there; replay: nothing of him is left
//   duree     time to beat him with every weapon, played by a bot that dodges late, like a child (long: about a minute)
//   hud       pictures of the bar and the banner (run with --device desktop | mobile | portrait), overlaps
//   budget    low tier: him, a full wave around, lightning falling — whole frame
//   beaute    pictures
//   node tools/shot.mjs --script tools/scenarios/boss.mjs --out shots/boss/a.png --params "monde=arene&q=low" --size 640x360

const ALL = ['vagues', 'arrivee', 'griffe', 'eclairs', 'colere', 'coince', 'fin', 'mort'];

export default async ({ page, shot, ev, frames, log }) => {
  const parts = (process.env.BOSS_PARTS || ALL.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  const fails = [];
  const check = (ok, what, detail = '') => { log(ok ? '  ok  ' : '  FAIL', what, detail); if (!ok) fails.push(what); };
  const arena = await ev(`__game.ctx.world === 'arene'`);
  const Z = (js) => ev(`__zombies.${js}`);
  const st = () => Z('state()');

  // ---- the game loop by hand: 30 steps a second of game time, nothing drawn; the game stands still between two calls
  // (except in the picture parts: `live`)
  await page.evaluate(() => {
    const g = window.__game, ctx = g.ctx, R = ctx.render, r = R.renderer, loop = r.getAnimationLoop(), draw = R.render, clock = performance.now.bind(performance);
    let t = 0, ahead = 0; // the page's clock never goes back: it keeps the time played by hand
    performance.now = () => clock() + ahead;
    window.__live = false;
    window.__tick = null; // called before every step
    window.__sim = (cond, seconds, show = false, dt = 1 / 30) => { // `show`: the last step is drawn
      const test = typeof cond === 'string' ? (0, eval)(`(() => (${cond}))`) : cond;
      const sync = g.sync;
      R.render = () => {}; g.sync = false; g.frozen = false;
      t = clock() + ahead; performance.now = () => t;
      loop(); // (the first step only sets the clock)
      let s = 0;
      try { while (s < seconds && !test()) { if (window.__tick) window.__tick(dt); t += dt * 1000; loop(); s += dt; } if (show) { R.render = draw; t += 1; loop(); } }
      finally { ahead = t - clock(); performance.now = () => clock() + ahead; R.render = draw; g.sync = sync; g.frozen = !window.__live; }
      return { ok: !!test(), s: +s.toFixed(2) };
    };
    /** Steers the hero toward (dx, dz) in the world (0, 0 = stop) with the real controls. */
    const f = { x: 0, z: 0 };
    let mx = 0, my = 0; // (the input module writes the real stick every frame: the scenario's goes first)
    ctx.input.move = { get x() { return mx; }, set x(_v) {}, get y() { return my; }, set y(_v) {} };
    window.__steer = (dx, dz) => {
      const e = ctx.camera.matrixWorld.elements, l = Math.hypot(e[8], e[10]) || 1, m = Math.hypot(dx, dz);
      f.x = -e[8] / l; f.z = -e[10] / l;
      if (m < 1e-4) { mx = 0; my = 0; return; }
      my = (dx * f.x + dz * f.z) / m; mx = (-dx * f.z + dz * f.x) / m;
    };
    window.__B = () => window.__zombies.boss;
  });
  const sim = (cond, seconds) => page.evaluate(([c, s]) => window.__sim(c, s), [cond, seconds]);
  const moves = (m) => ev(`__zombies.events.filter((e) => e[1] === 'boss:move' && e[2].startsWith('${m}')).map((e) => e[2])`);
  const mark = () => ev(`__zombies.events.length = 0`);
  const tp = (x, z, yaw = 0, from = 70) => ev(`(() => { const y = __zombies.engine.groundAt(${x}, ${from}, ${z}, 40); __game.teleport(${x}, y + 0.05, ${z}, ${yaw}); })()`);
  const fresh = async () => {
    await ev(`__tick = null; __steer(0, 0); __game.cam(); __game.ctx.zombies.restart(); __zombies.freeze(false); __zombies.noSpawn(true); __zombies.invincible(false); __B().only = null`);
    await sim('false', 0.2);
  };
  // an open place in both worlds, him 3 m in front of the hero
  const spot = arena ? [0, 12] : [0, 8];
  const HOLD = arena ? [0, 12, 0, 9] : await ev(`(() => { // the hamlet: a clear pair of places found on the map
    for (let r = 4; r < 20; r += 1) for (let a = 0; a < 6.28; a += 0.3) {
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (__B().findSpot({ x, y: 50, z }, 2.8, 3.2) && __B().findSpot({ x, y: 50, z }, 0, 0.3)) { __B().findSpot({ x, y: 50, z }, 2.8, 3.2); return [x, z, __B().spot.x, __B().spot.z]; }
    } return [0, 8, 0, 5]; })()`);
  const place = async (hx, hz, bx, bz, only) => {
    await tp(hx, hz, Math.atan2(bx - hx, bz - hz));
    await ev(`__B().only = 'none'; __zombies.spawnAt('foudre', ${bx}, ${bz}, ${Math.atan2(hx - bx, hz - bz)}, 'foudre', true); __B().only = ${only ? `'${only}'` : 'null'}`);
  };

  log(`boss (${arena ? 'arène' : 'nuit'}): parts`, parts.join(', '));

  if (parts.includes('vagues')) {
    log('— vagues');
    const T = await ev(`(() => { const B = __zombies.tuning.BOSS; return { name: B.name, waves: [1,2,3,4,5${arena ? ',6,10,15,20,25,30,35' : ''}].map((n) => [n, __zombies.wave(n)]) }; })()`);
    const on = (k) => T.waves.filter((w) => w[1][k] > 0).map((w) => `${w[0]}${w[1][k] > 1 ? '×' + w[1][k] : ''}`).join(',');
    if (arena) {
      check(on('foudre') === '10,20,30', `${T.name} at waves 10, 20, 30`, on('foudre'));
      check(on('geant') === '5,15,25×2,35×2', 'the giant keeps 5, 15 — two of them at 25, 35', on('geant'));
    } else check(on('foudre') === '5', `${T.name} in the last wave of the night only`, on('foudre'));
  }

  if (parts.includes('arrivee')) {
    log('— arrivee');
    for (const n of arena ? [10, 20] : [5]) {
      await fresh();
      await tp(spot[0], spot[1], Math.PI);
      await ev(`__zombies.noSpawn(false); __zombies.invincible(true); __zombies.setWave(${n}); __zombies.skipCalm()`);
      await mark();
      // the others are beaten as soon as they come, so that he is alone
      await ev(`__tick = () => { for (const z of __zombies.engine.zombies) if (z.active && z.kind !== 'foudre' && z.mode !== 'defeat') __zombies.engine.strike(z, 99, 1, 0, 0, 0); }`);
      let r = await sim(`!!__B().z`, 90);
      check(r.ok, `wave ${n}: he comes`, `${r.s} s after the start of the wave`);
      const a = await ev(`(() => { const z = __B().z, p = __game.ctx.player.position; const d0 = z.hp; const hit = __zombies.engine.strike(z, 5, 1, 0, 5, 1); return { d: Math.hypot(z.x - p.x, z.z - p.z), dead: hit, same: z.hp === d0, hp: z.maxHp, mode: z.mode, name: __game.ctx.zombies.boss?.name, ev: __zombies.events.filter((e) => e[1] === 'zombies:boss').length }; })()`);
      check(a.d > 4.5 && a.d < 30, 'he arrives at some distance', `${a.d.toFixed(1)} m`);
      check(a.mode === 'spawn' && a.same, 'he cannot be hit while he arrives');
      check(a.ev === 1 && !!a.name, 'zombies:boss and his name', a.name);
      log('       health', a.hp);
      const c = (await ev(`__zombies.events.filter((e) => e[1] === 'player:hurt').length`));
      r = await sim(`__B().z?.mode === 'walk'`, 6);
      check(r.ok && c === 0, 'he walks after his entrance', `${r.s} s`);
      check(await ev(`document.querySelector('.cz-boss').classList.contains('show') && document.querySelector('.cz-boss-name').textContent === __zombies.tuning.BOSS.name`), 'the bar shows his name');
      check((await moves('arrive')).length === 1 && (await moves('bolt')).length >= 1, 'roar and bolt');
    }
  }

  if (parts.includes('griffe')) {
    log('— griffe');
    await fresh(); await mark();
    await place(...HOLD, 'claw');
    const h0 = (await st()).hearts;
    let r = await sim(`__B().act === 'windup'`, 6);
    check(r.ok, 'he draws his arm back', `${r.s} s`);
    r = await sim(`__B().act === 'swipe'`, 3);
    check(r.s >= 0.9, 'the wind-up is long enough to read', `${r.s} s`);
    let s = await st();
    check(s.hearts === h0 - 1 && (await moves('claw'))[0] === 'claw hit', 'a hero who stays loses one heart', `${h0} → ${s.hearts}`);
    // step back when the arm goes up (0.35 s to react)
    await fresh(); await place(...HOLD, 'claw'); await mark();
    await ev(`(() => { let w = 0; __tick = (dt) => { const b = __B(), z = b.z, p = __game.ctx.player.position; if (!z) return; w = b.act === 'windup' ? w + dt : 0; if (w > 0.35) __steer(p.x - z.x, p.z - z.z); else __steer(0, 0); }; })()`);
    await sim(`__B().act === 'swipe'`, 8);
    check((await moves('claw'))[0] === 'claw' && (await st()).hearts === h0, 'stepping back avoids it', (await moves('claw')).join());
    // run round him
    await fresh(); await place(...HOLD, 'claw'); await mark();
    await ev(`(() => { let w = 0; __tick = (dt) => { const b = __B(), z = b.z, p = __game.ctx.player.position; if (!z) return; w = b.act === 'windup' ? w + dt : 0; if (w > 0.35) { const dx = p.x - z.x, dz = p.z - z.z, l = Math.hypot(dx, dz); __steer(-dz / l + dx / l * (2.2 - l), dx / l + dz / l * (2.2 - l)); } else __steer(0, 0); }; })()`);
    await sim(`__B().act === 'swipe'`, 8);
    check((await moves('claw'))[0] === 'claw' && (await st()).hearts === h0, 'running round him avoids it', (await moves('claw')).join());
    // walking into him does not hurt
    await fresh(); await place(...HOLD, 'none');
    await ev(`__tick = () => { const z = __B().z, p = __game.ctx.player.position; if (z) __steer(z.x - p.x, z.z - p.z); }`);
    await sim('false', 3);
    check((await st()).hearts === h0, 'touching him does not hurt');
  }

  if (parts.includes('eclairs')) {
    log('— eclairs');
    await fresh(); await mark();
    await place(...HOLD, 'bolt');
    const h0 = (await st()).hearts;
    let r = await sim(`__B().act === 'volley'`, 12);
    check(r.ok, 'his horns charge, the circles appear', `${r.s} s`);
    const n = await ev(`__B().spots.filter((s) => s.active).length`);
    check(n >= 3, 'one circle under the hero, others around', `${n}`);
    r = await sim(`__zombies.events.some((e) => e[2] === 'bolt hit')`, 3);
    check(r.ok && r.s >= 0.9, 'a hero who stays is struck', `${r.s} s after the circles`);
    await sim(`__B().act === 'none'`, 3);
    check((await st()).hearts === h0 - 1, 'one heart for the whole volley', `${h0} → ${(await st()).hearts}`);
    // leaving the circles, 0.35 s to react, six volleys
    await fresh(); await place(...HOLD, 'bolt'); await mark();
    await ev(`(() => { let w = 0; __tick = (dt) => {
      const b = __B(), p = __game.ctx.player.position; b.boltIn = Math.min(b.boltIn, 0.5);
      w = b.act === 'volley' ? w + dt : 0; __steer(0, 0);
      if (w > 0.35) for (const s of b.spots) if (s.active && Math.hypot(p.x - s.x, p.z - s.z) < s.r + 0.4) { __steer(p.x - s.x || 0.1, p.z - s.z); break; } }; })()`);
    await sim(`__zombies.events.filter((e) => e[2] === 'circles').length >= 6 && __B().act === 'none'`, 60);
    const v = { n: (await moves('circles')).length, hit: (await moves('bolt hit')).length };
    check(v.n >= 6 && v.hit === 0, 'leaving the circles avoids every bolt', JSON.stringify(v));
    if (arena) {
      await fresh();
      const b = await ev(`__game.ctx.level.zombies.barrels[0]`), l = Math.hypot(b[0], b[2]), u = [b[0] / l, b[2] / l];
      await place(b[0] - u[0] * 1.8, b[2] - u[1] * 1.8, b[0] - u[0] * 7, b[2] - u[1] * 7, 'bolt');
      r = await sim(`__zombies.state().barrels.some((x) => x !== 'ok')`, 12);
      check(r.ok, 'a bolt near a barrel lights it', (await st()).barrels.join());
    }
  }

  if (parts.includes('colere')) {
    log('— colere');
    await fresh(); await ev(`__zombies.invincible(true)`); await place(...HOLD, 'none'); await mark();
    const speed = async () => { // the hero walks away, the boss follows: his speed over a second
      await ev(`(() => { const z = __B().z, p = __game.ctx.player.position; __tick = () => { const dx = p.x - z.x, dz = p.z - z.z; if (Math.hypot(dx, dz) < 8) __steer(dx, dz); else __steer(0, 0); }; })()`);
      await sim(`Math.hypot(__B().z.x - __game.ctx.player.position.x, __B().z.z - __game.ctx.player.position.z) > 6`, 5);
      const a = await ev(`[__B().z.x, __B().z.z]`); await sim('false', 1); const b = await ev(`[__B().z.x, __B().z.z]`);
      return +Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(2);
    };
    const v0 = await speed();
    await ev(`__zombies.engine.strike(__B().z, __B().z.maxHp * 0.6, 0, 1, 0, 0)`); await sim('false', 0.3);
    check(!(await ev(`__B().enraged`)), 'calm at 40 % of his health');
    await ev(`__zombies.engine.strike(__B().z, __B().z.maxHp * 0.1, 0, 1, 0, 0)`); await sim('false', 0.3);
    const v1 = await speed();
    check((await ev(`__B().enraged`)) && (await moves('rage')).length === 1 && v1 > v0 * 1.1, 'angry at 30 %, faster', `${v0} → ${v1} m/s`);
  }

  if (parts.includes('coince')) {
    log('— coince: he reaches the hero from everywhere and stays on the ground');
    // [hero, boss] places: behind graves / houses, against the fence, the other islands, the watchtower
    const P = await ev(`(() => {
      const L = __game.ctx.level, isl = L.islands, out = [], g = (x, z, y = 70) => __zombies.engine.groundAt(x, y, z, 40);
      const free = (i, r) => { for (let k = 0; k < 60; k++) { const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * r, x = i.x + Math.sin(a) * d, z = i.z + Math.cos(a) * d; if (__B().findSpot({ x, y: i.topY, z }, 0, 1.5)) return [__B().spot.x, __B().spot.z]; } return null; };
      const hero = (i, r) => { for (let k = 0; k < 60; k++) { const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * r, x = i.x + Math.sin(a) * d, z = i.z + Math.cos(a) * d, y = g(x, z); if (Math.abs(y - i.topY) < 0.5) return [x, z]; } return [i.x, i.z]; };
      for (let n = 0; n < ${+(process.env.BOSS_PLACES || (arena ? 14 : 8))}; n++) { const h = hero(isl[0], isl[0].flatRadius - 2), b = free(isl[0], isl[0].flatRadius - 4); if (b) out.push([...h, ...b, isl[0].id]); }
      for (const i of isl.slice(1)) for (let n = 0; n < 2; n++) { const h = hero(i, i.flatRadius - 2), b = free(isl[0], 14); if (b && i.flatRadius > 5) out.push([...h, ...b, i.id]); }
      return out; })()`);
    let ok = 0, worst = 0, minY = 1e9, far = 0; const bad = [];
    for (const [hx, hz, bx, bz, id] of P) {
      await fresh(); await ev(`__zombies.invincible(true)`);
      await place(hx, hz, bx, bz, null);
      await ev(`window.__low = 1e9; window.__out = 0; __tick = () => { const b = __B(), z = b.z; if (!z) return; b.boltIn = 9; if (b.away) return; const g = __zombies.engine.groundAt(z.x, z.y + 1, z.z, 6); if (!isFinite(g)) window.__out++; window.__low = Math.min(window.__low, z.y); }`);
      const r = await sim(`__B().act === 'windup'`, 25);
      const e = await ev(`({ y: +__B().z?.y.toFixed(1), far: __B().farFor, stuck: __B().stuckFor, ev: __zombies.events.slice(-6).map((o) => o[2]).join(), low: __low, out: __out, z: [__B().z?.x.toFixed(1), __B().z?.z.toFixed(1)], act: __B().act })`);
      if (r.ok && e.out < 3) ok++; else bad.push(JSON.stringify({ id, hero: [hx.toFixed(1), hz.toFixed(1)], from: [bx.toFixed(1), bz.toFixed(1)], ...e }));
      worst = Math.max(worst, r.s); minY = Math.min(minY, e.low); far = Math.max(far, e.out);
    }
    check(ok === P.length, 'he comes close enough to strike every time', `${ok}/${P.length}, slowest ${worst} s, lowest ${minY.toFixed(1)}, frames without ground ${far} ${bad.join(' ')}`);
    if (arena) { // two minutes of a hero running around the cemetery: he never crosses the fence
      await fresh(); await ev(`__zombies.invincible(true)`); await place(0, 16, 0, 9, null);
      await ev(`(() => { let a = 0; window.__r = 0; __tick = (dt) => { a += dt * 0.25; const p = __game.ctx.player.position, z = __B().z; if (!z) return; const x = Math.sin(a) * (a % 6 < 3 ? 20 : 8), y = Math.cos(a) * (a % 6 < 3 ? 20 : 8); __steer(x - p.x, y - p.z); window.__r = Math.max(window.__r, Math.hypot(z.x, z.z)); }; })()`);
      await sim('false', 120);
      check((await ev(`__r`)) < 23, 'he stays inside the fence for two minutes', `${(await ev(`__r`)).toFixed(1)} m from the centre`);
    } else { // up the watchtower, his bolts still reach; thrown into the void, he comes back
      await fresh(); await place(...HOLD, 'bolt'); await mark();
      await tp(-9, -16, 0, 80);
      const y = await ev(`__game.ctx.player.position.y`);
      const r = await sim(`__zombies.events.some((e) => e[2] === 'bolt hit')`, 20);
      check(r.ok, 'up the watchtower his bolts still fall on the hero', `y ${y.toFixed(1)}, ${r.s} s`);
    }
    await fresh(); await ev(`__zombies.invincible(true)`); await place(...HOLD, 'none');
    await ev(`(() => { const z = __B().z; z.x += 80; z.y -= 5; z.grounded = false; z.vy = -5; })()`);
    const r = await sim(`__B().z && !__B().away && Math.hypot(__B().z.x - __game.ctx.player.position.x, __B().z.z - __game.ctx.player.position.z) < 14 && __B().z.mode === 'walk'`, 15);
    check(r.ok, 'in the void, he comes back in a bolt', JSON.stringify(r));
  }

  if (parts.includes('fin')) {
    log('— fin');
    await fresh(); await tp(spot[0], spot[1], Math.PI);
    const n = arena ? 10 : 5;
    await ev(`__zombies.noSpawn(false); __zombies.invincible(true); __zombies.setWave(${n}); __zombies.skipCalm()`);
    await mark();
    await ev(`__tick = () => { for (const z of __zombies.engine.zombies) if (z.active && z.kind !== 'foudre' && z.mode !== 'defeat') __zombies.engine.strike(z, 99, 1, 0, 0, 0); }`);
    await sim(`__B().z?.mode === 'walk' && __zombies.state().left === 1`, 120);
    await sim('false', 8);
    let s = await st();
    check(s.stage === 'vague' && s.left === 1 && s.phase === 'playing', 'everyone else beaten: the wave goes on while he stands', JSON.stringify({ stage: s.stage, left: s.left }));
    const c0 = s.coins;
    await ev(`__zombies.engine.strike(__B().z, 9999, 1, 0, 0, 0)`);
    await sim('false', 1);
    s = await st();
    check(s.phase === 'playing' && s.stage === 'vague' && !s.boss, 'his defeat plays first, the bar goes', JSON.stringify({ stage: s.stage, boss: s.boss }));
    const r = await sim(`__zombies.state().stage !== 'vague'`, 5);
    s = await st();
    const k = await ev(`__zombies.tuning.NIGHT.coins`);
    check(s.coins - c0 >= k.foudre && k.foudre > k.geant, 'coins, more than the giant', `+${s.coins - c0} (${k.foudre} for him)`);
    if (arena) check(r.ok && s.stage === 'calme' && s.phase === 'playing', 'the arena goes on: the calm', s.stage);
    else check(r.ok && s.phase === 'won', 'the night is won', s.phase);
    check(!(await ev(`!!__B().z || __B().spots.some((o) => o.active)`)), 'nothing of him is left');
  }

  if (parts.includes('mort')) {
    log('— mort');
    await fresh(); await place(...HOLD, 'bolt');
    await sim(`__B().act === 'volley'`, 12);
    await ev(`__zombies.hurt(99)`); await sim('false', 1.5);
    let s = await st();
    check(s.phase === 'lost' && (await ev(`__B().z?.mode`)) === 'cheer', 'lost: he dances', s.phase);
    await ev(`__zombies.noSpawn(false); __game.ctx.zombies.restart()`); await sim('false', 0.3);
    s = await st();
    const left = await ev(`({ z: !!__B().z, spots: __B().spots.filter((o) => o.active).length, act: __B().act, enraged: __B().enraged, alive: __zombies.engine.alive, bar: document.querySelector('.cz-boss').classList.contains('show'), root: __game.ctx.scene.getObjectByName('zombies-boss-root').visible })`);
    check(s.phase === 'playing' && s.wave === 0 && s.hearts === s.maxHearts && !left.z && !left.spots && left.act === 'none' && !left.enraged && !left.alive && !left.bar && !left.root, 'replay: nothing of him is left', JSON.stringify(left));
  }

  // =========================================================================== duree
  if (parts.includes('duree')) {
    log('— duree: a bot that reacts 0.45 s late and keeps striking');
    const weapons = (process.env.BOSS_WEAPONS || 'poings,epee,hache,arbalete,baton').split(',');
    for (const w of weapons) for (let run = 0; run < +(process.env.BOSS_RUNS || 2); run++) {
      await fresh(); await ev(`__zombies.invincible(true); ${w === 'poings' ? '' : `__zombies.give('${w}')`}`);
      await place(...HOLD, null); await mark();
      if (arena) await ev(`__B().z.hp = __B().z.maxHp = __zombies.tuning.bossHp(${process.env.BOSS_WAVE || 10}, __zombies.state().difficulty)`);
      await ev(`(() => { let danger = 0, turn = 0, still = 0, lx = 0, lz = 0; const reach = { poings: 1.7, epee: 2.4, hache: 3, arbalete: 9, baton: 9 }['${w}']; const p = __game.ctx.player.position, inp = __game.ctx.input;
        __tick = (dt) => {
          const b = __B(), z = b.z; if (!z) { __steer(0, 0); return; }
          const dx = z.x - p.x, dz = z.z - p.z, d = Math.hypot(dx, dz) || 1;
          let sx = 0, sz = 0, risk = false;
          for (const s of b.spots) if (s.active) { const l = Math.hypot(p.x - s.x, p.z - s.z); if (l < s.r + 0.5) { risk = true; sx = p.x - s.x || 0.1; sz = p.z - s.z; break; } }
          if (!risk && b.act === 'windup' && d < 5.2) { risk = true; sx = -dx; sz = -dz; }
          danger = risk ? danger + dt : 0;
          inp.attackPressed = true;
          // look at him, as a child does (shots go where the camera looks)
          const e = __game.ctx.camera.matrixWorld.elements, off = Math.atan2(dx, dz) - Math.atan2(-e[8], -e[10]);
          inp.look.x = Math.max(-3 * dt, Math.min(3 * dt, -(off - Math.PI * 2 * Math.floor((off + Math.PI) / (Math.PI * 2)))));
          // against a wall or a grave: go along it
          still = Math.hypot(p.x - lx, p.z - lz) < 0.03 ? still + dt : 0; lx = p.x; lz = p.z; turn = Math.max(0, turn - dt);
          const go = (x, z) => { if (still > 0.15 && !turn) turn = 0.9; if (turn) __steer(x * 0.3 - z, z * 0.3 + x); else __steer(x, z); };
          if (danger > 0.45) { go(sx, sz); return; }
          const want = reach >= 9 ? 7 : z.k.radius + reach * 0.75;
          if (d > want) go(dx, dz); else if (reach >= 9 && d < 5) go(-dx - dz * 0.6, -dz + dx * 0.6); else { still = 0; __steer(0, 0); }
        }; })()`);
      const hp = await ev(`__B().z.maxHp`);
      const r = await sim(`!__B().z || __B().dying`, 300);
      const hits = (await moves('claw hit')).length + (await moves('bolt hit')).length;
      log(`       ${w.padEnd(9)} ${String(r.s).padStart(6)} s  health ${hp}  caught ${hits}  claws ${(await moves('claw')).length}  volleys ${(await moves('circles')).length}  leaps ${(await moves('leap')).length}${r.ok ? '' : '  NOT BEATEN'}`);
      check(r.ok && r.s < 150, `beaten with ${w}`, `${r.s} s`);
    }
  }

  // =========================================================================== pictures: drawn for real from here on
  if (parts.some((p) => ['hud', 'budget', 'beaute'].includes(p))) await ev(`__live = true; __game.frozen = false`);
  if (parts.includes('hud')) {
    log('— hud');
    await fresh(); await ev(`__zombies.noSpawn(false); __zombies.invincible(true)`);
    await tp(spot[0], spot[1], Math.PI);
    await ev(`__zombies.setWave(${arena ? 10 : 5}); __zombies.skipCalm()`);
    await sim(`!!__B().z`, 90);
    await sim(`__B().z.mode === 'walk'`, 6);
    await ev(`__zombies.freeze(true)`);
    await page.waitForTimeout(600); await frames(3);
    const boxes = await ev(`(() => { const q = (s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(), o = getComputedStyle(e); return r.width && +o.opacity > 0.05 && o.visibility !== 'hidden' ? [r.left, r.top, r.right, r.bottom].map(Math.round) : null; };
      return { boss: q('.cz-boss'), wave: q('.cz-wave'), hearts: q('.cz-hearts'), cache: q('.cz-cache'), weapons: q('.cz-weapons'), coins: q('.cp-purse'), pause: q('.cp-pause-btn'), w: innerWidth, h: innerHeight }; })()`);
    log('       boxes', JSON.stringify(boxes));
    const hit = (a, b) => a && b && a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const over = ['wave', 'hearts', 'cache', 'weapons', 'coins', 'pause'].filter((k) => hit(boxes.boss, boxes[k]));
    check(boxes.boss && boxes.boss[0] >= 0 && boxes.boss[2] <= boxes.w && over.length === 0, 'his bar overlaps nothing', over.join());
    await shot(`hud-${arena ? 'arene' : 'nuit'}-${boxes.w}x${boxes.h}`);
  }

  if (parts.includes('budget')) {
    log('— budget (tier ' + (await ev(`__game.ctx.quality.tier`)) + ')');
    await fresh(); await ev(`__zombies.invincible(true); __zombies.give('all')`);
    const [hx, hz, bx, bz] = HOLD;
    await place(hx, hz, bx * 2 - hx, bz * 2 - hz, 'bolt');
    await ev(`__zombies.horde(11, 7${arena ? `, ['normal','rapide','sauteur','normal','costaud']` : ''})`);
    await sim(`__B().act === 'volley' && __B().t > 0.5`, 15);
    let dc = 0, tri = 0, share = null;
    for (let i = 0; i < 8; i++) { await ev(`__game.ctx.input.attackPressed = true`); await frames(1); const o = await ev(`__game.info()`); dc = Math.max(dc, o.drawCalls); tri = Math.max(tri, o.triangles); }
    share = await ev(`(() => { let t = 0; __game.ctx.scene.getObjectByName('zombies-boss-root').traverse((o) => { if (o.isMesh) t += o.geometry.index.count / 3; }); return t; })()`);
    check(dc <= 150 && tri <= 340000, 'whole frame ≤ 150 draw calls, ≤ 340k triangles', `${dc} dc, ${tri} tris (he alone: 2 dc, ${share} tris)`);
  }

  if (parts.includes('beaute')) {
    await ev(`(() => { const s = document.createElement('style'); s.textContent = '.cp-root{display:none!important}'; document.head.append(s); })()`);
    for (const [name, only, cond] of [['charge', 'bolt', `__B().act === 'charge' && __B().t > 0.4`], ['cercles', 'bolt', `__B().act === 'volley' && __B().t > 0.75`], ['eclair', 'bolt', `__zombies.events.some((e) => e[2].startsWith('bolt'))`], ['griffe', 'claw', `__B().act === 'windup' && __B().t > 0.8`], ['balayage', 'claw', `__B().act === 'swipe' && __B().t > 0.1`], ['fin', 'none', `__B().dying && __B().z.t > 1.2`]]) {
      await fresh(); await ev(`__zombies.invincible(true)`); await mark();
      const [hx, hz, bx, bz] = HOLD, dx = bx - hx, dz = bz - hz, l = Math.hypot(dx, dz), k = only === 'bolt' ? 7 : 3;
      await place(hx, hz, hx + dx / l * k, hz + dz / l * k, only);
      if (name === 'fin') await ev(`__zombies.engine.strike(__B().z, 9999, 0, 1, 0, 0)`);
      const sx = -dz / l, sz = dx / l;
      await ev(`__game.cam(${hx - dx / l * 5 + sx * 3.5}, ${50 + 4.2}, ${hz - dz / l * 5 + sz * 3.5}, ${hx + dx / l * k * 0.7}, ${51.6}, ${hz + dz / l * k * 0.7})`);
      await ev(`__live = false; __sim(${JSON.stringify(cond)}, 15, true)`);
      await shot(`${arena ? 'arene' : 'nuit'}-${name}`);
    }
  }

  await ev(`__tick = null; __steer(0, 0); __live = true; __game.frozen = false`);
  log(fails.length ? `boss: ${fails.length} FAIL — ${fails.join(' | ')}` : 'boss: all passed');
};
