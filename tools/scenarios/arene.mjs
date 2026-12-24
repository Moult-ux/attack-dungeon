// L'Arène du Cimetière — rules through the real game loop (`?monde=arene`). Design: docs/design/arene.md.
// Parts (env ARENE_PARTS, comma separated; default: all but `budget` and `beaute`):
//   titre     difficulty buttons on the title screen, record line, hearts per difficulty
//   caisse    the first calm drops the sword crate from the sky; it lands, the hint points at it, touching it gives the sword
//   vagues    endless: wave 6 follows wave 5, sauteurs come from wave 3, zombies get faster, never `won`
//   geant     wave 5: a giant falls from the sky, boss bar, its slam hurts a hero on the ground, not one in the air
//   sauteur   a sauteur leaps onto the hero and its touch costs a heart
//   tonneau   a sword blow lights a barrel; the blast defeats the zombies around and pushes the hero without hurting him
//   clos      the fence: a zombie thrown hard toward it stays inside
//   defaite   0 hearts → lost with the record saved (new record), end card « Tu as tenu jusqu'à la vague n »; restart
//   budget    low tier: 12 zombies + a giant + barrels going off — whole frame
//   beaute    pictures: the giant landing, a barrel blast, the crate falling
//   node tools/shot.mjs --script tools/scenarios/arene.mjs --out shots/arene/a.png --params "monde=arene" --size 640x360
//   ARENE_PARTS=budget node tools/shot.mjs --script tools/scenarios/arene.mjs --out shots/arene/a.png --params "monde=arene&q=low"

const ALL = ['titre', 'caisse', 'vagues', 'geant', 'sauteur', 'tonneau', 'clos', 'defaite'];

export default async ({ page, shot, ev, frames, log }) => {
  const parts = (process.env.ARENE_PARTS || ALL.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  const fails = [];
  const check = (ok, what, detail = '') => { log(ok ? '  ok  ' : '  FAIL', what, detail); if (!ok) fails.push(what); };

  await ev(`(() => { const g = __game, s = g.sample; g.__left = 0; g.__tick = null;
    g.sample = function () { s.call(g); if (g.__tick) g.__tick(); if (g.__left > 0 && --g.__left === 0) g.frozen = true; }; })()`);
  const run = () => ev(`__game.__left = 0; __game.frozen = false`);
  const until = async (cond, max) => {
    await run();
    const f0 = await ev(`__game.frame`);
    await page.waitForFunction(([c, f]) => { try { return !!(0, eval)(c) || window.__game.frame >= f; } catch { return false; } }, [cond, f0 + max], { timeout: 900_000, polling: 100 });
    return ev(cond);
  };
  const Z = (js) => ev(`__zombies.${js}`);
  const st = () => Z('state()');
  const evCount = (type, detail) => ev(`__zombies.events.filter((e) => e[1] === '${type}'${detail !== undefined ? ` && e[2] === '${detail}'` : ''}).length`);
  const center = await ev(`__game.ctx.level.islands[0]`);
  const tp = (x, z, yaw = 0) => ev(`(() => { const y = __zombies.engine.groundAt(${x}, ${center.topY + 8}, ${z}, 20); __game.teleport(${x}, (isFinite(y) ? y : ${center.topY}) + 0.05, ${z}, ${yaw}); })()`);
  const fresh = async () => {
    await run();
    await ev(`__game.ctx.zombies.restart(); __zombies.freeze(false); __zombies.noSpawn(false); __zombies.invincible(false); __game.__tick = null; __game.cam()`);
    await frames(3);
  };

  log('arene: parts', parts.join(', '));
  check(await ev(`__game.ctx.world === 'arene' && !!__game.ctx.zombies && document.querySelector('.cp-root').classList.contains('cp-monde-arene')`), 'arena world loaded');

  // =========================================================================== titre
  if (parts.includes('titre')) {
    log('— titre: difficulty and record on the title screen');
    const phase = await ev(`__game.ctx.game.phase`);
    if (phase === 'title') {
      const opts = await ev(`[...document.querySelectorAll('.cz-diff-opt')].map((b) => b.dataset.key + (b.classList.contains('on') ? '*' : '')).join(',')`);
      check(opts === 'facile,normal*,difficile', 'three difficulty buttons, Normal chosen', opts);
      check(/record/i.test(await ev(`document.querySelector('.cz-title-record')?.textContent ?? ''`)), 'record line on the title');
      await ev(`document.querySelector('.cz-diff-facile').click()`);
      await frames(2);
      let s = await st();
      check(s.difficulty === 'facile' && s.maxHearts === 7 && s.hearts === 7, 'Facile: 7 hearts', JSON.stringify({ d: s.difficulty, m: s.maxHearts }));
      check(await ev(`localStorage.getItem('cite-perchee:arene-difficulte') === 'facile'`), 'difficulty remembered');
      await ev(`document.querySelector('.cz-diff-difficile').click()`);
      await frames(2);
      s = await st();
      check(s.maxHearts === 4, 'Difficile: 4 hearts', String(s.maxHearts));
      await shot('titre');
      await ev(`document.querySelector('.cz-diff-normal').click()`);
      await frames(2);
      await ev(`__game.ctx.game.start()`);
      await frames(3);
    } else log('       (already started: skipped)');
    const s = await st();
    check(s.waves === 0 && s.maxHearts === 5 && Math.abs(s.countdown - 15) < 1.5 && s.tod === 1, 'start: endless, 5 hearts, a calm of 15 s, deep night', JSON.stringify({ w: s.waves, h: s.maxHearts, c: s.countdown }));
  }

  // =========================================================================== caisse
  if (parts.includes('caisse')) {
    log('— caisse: the sword crate falls from the sky');
    await fresh();
    await Z('noSpawn(true)');
    let s = await st();
    const sword = s.crates.find((c) => c.id === 'w_epee'), others = s.crates.filter((c) => c.id !== 'w_epee');
    check(sword && !sword.hidden && !sword.taken, 'first calm: the sword crate is falling', JSON.stringify(s.crates));
    check(others.every((c) => c.hidden), 'the other crates wait for their waves');
    check((await evCount('zombies:crate', 'epee')) >= 1, 'zombies:crate emitted');
    await frames(30);
    await shot('caisse-chute');
    await until(`__zombies.state().hint?.id === 'w_epee'`, 300);
    s = await st();
    check(s.hint && s.hint.id === 'w_epee', 'once landed, the hint points at it', JSON.stringify(s.hint));
    const c = await ev(`__game.ctx.level.zombies.caches.find((k) => k.id === 'w_epee').position`);
    await tp(c[0], c[2] + 3, Math.PI);
    await frames(4);
    await tp(c[0], c[2], Math.PI);
    await until(`__zombies.state().weapon === 'epee'`, 60);
    s = await st();
    check(s.weapon === 'epee' && s.crates.find((k) => k.id === 'w_epee').taken, 'touching the crate: the sword in hand', s.weapon);
    // the axe crate falls before wave 3
    await Z('setWave(3)');
    await frames(4);
    s = await st();
    check(!s.crates.find((k) => k.id === 'w_hache').hidden, 'the calm before wave 3 drops the axe crate');
  }

  // =========================================================================== vagues
  if (parts.includes('vagues')) {
    log('— vagues: endless');
    await fresh();
    const w = await ev(`[1, 2, 3, 5, 6, 10, 15, 20, 25, 40].map((n) => [n, __zombies.wave(n)])`);
    log('       waves', JSON.stringify(w));
    const at = (n) => w.find((e) => e[0] === n)[1];
    check(at(1).normal >= 4 && at(1).sauteur === 0 && at(1).geant === 0, 'wave 1: normals only');
    check(at(3).sauteur > 0, 'sauteurs from wave 3');
    check(at(5).geant === 1 && at(15).geant === 1 && at(6).geant === 0 && at(25).geant === 2, 'a giant at 5, 15; two at 25');
    check([10, 20, 40].every((n) => at(n).foudre === 1 && at(n).geant === 0) && at(5).foudre === 0, 'the boss at 10, 20, 40 instead (tools/scenarios/boss.mjs)');
    const tot = (o) => o.normal + o.rapide + o.costaud + o.sauteur + o.geant + o.foudre;
    check(tot(at(40)) <= 60 && tot(at(6)) > tot(at(1)), 'more zombies as waves go by, capped', `${tot(at(1))} → ${tot(at(6))} → ${tot(at(40))}`);
    await Z('noSpawn(true)');
    await Z('setWave(5)'); await Z('skipCalm()');
    await until(`__zombies.state().stage === 'vague'`, 20);
    await Z('finishWave()');
    await until(`__zombies.state().stage === 'calme'`, 60);
    let s = await st();
    check(s.phase === 'playing' && s.wave === 5 && s.stage === 'calme' && Math.abs(s.countdown - 10) < 1.5, 'after wave 5: a calm of 10 s, still playing (no dawn)', JSON.stringify({ p: s.phase, w: s.wave, c: s.countdown }));
    check(s.tod === 1, 'it stays night');
    await Z('skipCalm()');
    await until(`__zombies.state().wave === 6`, 30);
    s = await st();
    check(s.wave === 6 && s.speedScale > 1.05, 'wave 6 comes, zombies a little faster', `speed ×${s.speedScale}`);
    check(/^Vague [67]$/.test(await ev(`document.querySelector('.cz-wave-main').textContent`)), 'HUD: « Vague 6 » or « 7 » (no « / n »)', await ev(`document.querySelector('.cz-wave-main').textContent`));
  }

  // =========================================================================== geant
  if (parts.includes('geant')) {
    log('— geant: wave 5');
    await fresh();
    await Z('give("epee")');
    await tp(0, 12, Math.PI);
    await Z('setWave(5)'); await Z('skipCalm()');
    await until(`__zombies.list().some((z) => z.kind === 'geant')`, 600);
    check((await evCount('zombies:giant')) >= 1, 'zombies:giant emitted');
    await frames(10);
    await shot('geant-chute');
    await until(`__zombies.list().some((z) => z.kind === 'geant' && z.mode === 'walk')`, 200);
    let s = await st();
    check(s.boss && s.boss.hp > 30 && s.boss.max === s.boss.hp, 'boss bar: the giant at full health', JSON.stringify(s.boss));
    await frames(4);
    check(await ev(`document.querySelector('.cz-boss').classList.contains('show')`), 'HUD shows the giant bar');
    await shot('geant-barre');
    // the others leave; the slam: standing next to it on the ground → a heart
    await ev(`__zombies.engine.zombies.forEach((z) => { if (z.active && z.kind !== 'geant') z.active = false; }); __zombies.noSpawn(true)`);
    const g = await ev(`(() => { const z = __zombies.engine.zombies.find((o) => o.active && o.kind === 'geant'); return [z.x, z.z]; })()`);
    const h0 = (await st()).hearts;
    await ev(`__zombies.invincible(false)`);
    await tp(g[0] + 2.5, g[1], -Math.PI / 2);
    await until(`__zombies.events.filter((e) => e[1] === 'player:hurt').length > 0 && __zombies.state().hearts < ${h0}`, 400);
    s = await st();
    check(s.hearts === h0 - 1, 'the slam takes a heart from a hero on the ground', `${h0} → ${s.hearts}`);
    // jumping: hold the hero in the air when the next slam comes (invincible to its touches: only the slam counts)
    await ev(`__zombies.invincible(true)`);
    await ev(`__game.__tick = () => { const p = __game.ctx.player; const z = __zombies.engine.zombies.find((o) => o.active && o.kind === 'geant'); if (z && z.act > 0 && z.act < 0.25 && p.grounded) __game.ctx.input.jumpPressed = true; }`);
    const slams0 = await evCount('zombie:slam');
    await until(`__zombies.events.filter((e) => e[1] === 'zombie:slam').length > ${slams0}`, 400);
    const last = await ev(`__zombies.events.filter((e) => e[1] === 'zombie:slam').pop()`);
    check(last && last[2] === 'miss', 'a jump over the shockwave: it misses', JSON.stringify(last));
    await ev(`__game.__tick = null`);
    // beat it with the sword
    await ev(`__game.__tick = () => { __game.ctx.input.attackPressed = true; }`);
    await until(`!__zombies.list().some((z) => z.kind === 'geant')`, 3000);
    s = await st();
    check(!s.boss, 'the giant is beaten with the sword', JSON.stringify(s.boss));
    await ev(`__game.__tick = null; __zombies.invincible(false)`);
  }

  // =========================================================================== sauteur
  if (parts.includes('sauteur')) {
    log('— sauteur: a leap onto the hero');
    await fresh();
    await Z('noSpawn(true)');
    await tp(0, 12, Math.PI);
    await frames(3);
    const h0 = (await st()).hearts;
    await Z(`spawnAt('sauteur', 0, 6, 0)`);
    await until(`__zombies.engine.zombies.some((z) => z.active && z.leap)`, 300);
    check(true, 'the sauteur leaps');
    await shot('sauteur-saut');
    await until(`__zombies.state().hearts < ${h0}`, 200);
    check((await st()).hearts === h0 - 1, 'its touch costs a heart', `${h0} → ${(await st()).hearts}`);
  }

  // =========================================================================== tonneau
  if (parts.includes('tonneau')) {
    log('— tonneau: a blow lights a barrel; the blast');
    await fresh();
    await Z('noSpawn(true)'); await Z('give("epee")');
    const b = await ev(`__game.ctx.level.zombies.barrels[0]`);
    const ang = Math.atan2(b[2] - center.z, b[0] - center.x);
    // the hero 1.6 m inward of the barrel, facing it; three zombies frozen around the barrel's far side
    const ux = Math.cos(ang), uz = Math.sin(ang);
    const hx = b[0] - ux * 1.6, hz = b[2] - uz * 1.6;
    await tp(hx, hz, Math.atan2(b[0] - hx, b[2] - hz));
    await Z('freeze(true)');
    // behind the barrel (outward) and to its sides
    for (const [f, l] of [[1.5, 0], [0.9, 1.3], [0.9, -1.3]]) await Z(`spawnAt('normal', ${b[0]} + ${ux} * ${f} - ${uz} * ${l}, ${b[2]} + ${uz} * ${f} + ${ux} * ${l}, 0)`);
    await frames(3);
    const h0 = (await st()).hearts, def0 = (await st()).defeated;
    await Z('attack()');
    await until(`__zombies.state().barrels[0] === 'lit'`, 30);
    check((await st()).barrels[0] === 'lit', 'the sword blow lights the barrel');
    // step back out of the blast? no: stay — the hero is pushed but not hurt
    await until(`__zombies.state().barrels[0] === 'gone'`, 120);
    await frames(2);
    await shot('tonneau-boum');
    await until(`__zombies.state().defeated >= ${def0 + 3}`, 120);
    const s = await st();
    check(s.defeated >= def0 + 3, 'the blast defeats the zombies around', `${def0} → ${s.defeated}`);
    check(s.hearts === h0, 'the hero is not hurt', `${h0} → ${s.hearts}`);
    check((await evCount('barrel:boom')) >= 1, 'barrel:boom emitted');
    await Z('freeze(false)');
    // back at the next calm
    await Z('setWave(2)');
    await frames(2);
    check((await st()).barrels.every((x) => x === 'ok'), 'every barrel is back at the calm');
  }

  // =========================================================================== clos
  if (parts.includes('clos')) {
    log('— clos: nobody leaves the cemetery');
    await fresh();
    await Z('noSpawn(true)'); await Z('freeze(true)');
    const R = 19;
    const slot = await Z(`spawnAt('normal', ${R}, 0, 0)`);
    await ev(`(() => { const z = __zombies.engine.zombies[${slot}]; __zombies.engine.strike(z, 0.1, 1, 0, 30, 9); })()`);
    await frames(80);
    const z = await ev(`(() => { const z = __zombies.engine.zombies[${slot}]; return { active: z.active, r: Math.hypot(z.x - ${center.x}, z.z - ${center.z}), fell: z.fell }; })()`);
    check(z.active && z.r < 24 && !z.fell, 'a zombie thrown hard at the fence stays inside', JSON.stringify(z));
    await Z('freeze(false)');
    // the hero: run and jump at the fence
    await tp(17, 0, Math.PI / 2);
    await ev(`__game.__tick = () => { __game.ctx.input.move.x = 0; __game.ctx.input.move.y = 1; if (__game.ctx.player.grounded) __game.ctx.input.jumpPressed = true; }`);
    await frames(150);
    await ev(`__game.__tick = null; __game.ctx.input.move.y = 0`);
    const p = await ev(`(() => { const p = __game.ctx.player.position; return { r: Math.hypot(p.x - ${center.x}, p.z - ${center.z}), y: p.y }; })()`);
    check(p.r < 23.5 && p.y > center.topY - 2, 'the hero jumping at the fence stays inside', JSON.stringify(p));
  }

  // =========================================================================== defaite
  if (parts.includes('defaite')) {
    log('— defaite: the record');
    await fresh();
    await ev(`localStorage.removeItem('cite-perchee:arene-record')`);
    await Z('noSpawn(true)');
    await Z('setWave(30)'); await Z('skipCalm()');
    await until(`__zombies.state().wave === 30`, 30);
    const before = await ev(`__game.ctx.zombies.record`);
    await Z('hurt(9)');
    await until(`__game.ctx.game.phase === 'lost'`, 10);
    const lost = await ev(`__zombies.events.filter((e) => e[1] === 'zombies:lost').length`);
    check(lost >= 1 && (await ev(`__game.ctx.game.phase`)) === 'lost', 'no heart left: lost');
    check((await ev(`__game.ctx.zombies.record`)) === 30 && before < 30, 'record saved: wave 30', `${before} → ${await ev(`__game.ctx.zombies.record`)}`);
    await until(`document.querySelector('.cz-end.open')`, 200);
    const card = await ev(`({ line: document.querySelector('.cz-end-line').textContent, rec: document.querySelector('.cz-end-record').textContent })`);
    check(/vague 30/.test(card.line) && /Nouveau record/.test(card.rec), 'end card: « Tu as tenu jusqu’à la vague 30 », « Nouveau record ! »', JSON.stringify(card));
    await shot('defaite-record');
    await ev(`document.querySelector('.cz-end-retry').click()`);
    await frames(4);
    const s = await st();
    check(s.phase === 'playing' && s.wave === 0 && s.hearts === s.maxHearts, 'Réessayer: a new run');
  }

  // =========================================================================== budget
  if (parts.includes('budget')) {
    log('— budget (tier ' + (await ev(`__game.ctx.quality.tier`)) + ')');
    await fresh();
    await Z('noSpawn(true)'); await Z('invincible(true)'); await Z('give("all")');
    await tp(0, 12, Math.PI);
    await Z('horde(12, 7)');
    await Z(`spawnAt('geant', 0, 4, 0)`);
    await Z('lightBarrel()');
    await ev(`__game.__tick = () => { __game.ctx.input.attackPressed = true; }`);
    await frames(20);
    const info = await ev(`__game.info()`);
    log('       frame', JSON.stringify({ dc: info.drawCalls, tri: info.triangles }));
    check(info.drawCalls <= 150 && info.triangles <= 340000, 'whole frame ≤ 150 draw calls, ≤ 340k triangles', `${info.drawCalls} dc, ${info.triangles} tris`);
    await ev(`__game.__tick = null`);
  }

  // =========================================================================== beaute
  if (parts.includes('beaute')) {
    await fresh();
    await Z('noSpawn(true)'); await Z('invincible(true)');
    await tp(0, 13, Math.PI);
    await Z('setWave(5)'); await Z('skipCalm()');
    await until(`__zombies.list().some((z) => z.kind === 'geant')`, 600);
    await frames(24); await shot('beaute-geant');
    await Z('horde(6, 5)'); await Z('lightBarrel()'); await frames(40); await shot('beaute-boum');
  }

  await run();
  log(fails.length ? `arene: ${fails.length} FAIL — ${fails.join(' | ')}` : 'arene: all passed');
};
