// La Nuit des Zombies — rules, weapons and budget, through the real game loop (`?monde=zombies`).
// Parts (env ZOMBIES_PARTS, comma separated; default: every part but `beaute`):
//   vague    the first wave fought with real attack input (attackPressed set between frames, as a button would)
//   cache    the keyboard bot walks into the sword rack: weapon:found, the sword in hand
//   armes    every weapon hits a zombie (sword, axe, crossbow bolt, fireball)
//   degats   a zombie's touch costs a heart, the hero blinks invincible, a heart potion gives it back (and comes back)
//   chute    a fall off the islands: respawn, minus one heart
//   defaite  zero hearts → lost (hero frozen, zombies cheer) → restart()
//   aube     five waves → dawn: the sky steps toward day after each wave, won, coins for the dawn
//   budget   low tier, 12 zombies around the hero, weapons and effects going: whole frame and our share
//   beaute   beauty shots: horde at night, fireball hit, defeat pop, sword in hand close-up, a weapon rack
//   node tools/shot.mjs --script tools/scenarios/zombies.mjs --out shots/zombies-team/z.png --params "monde=zombies" --size 640x360
//   ZOMBIES_PARTS=budget node tools/shot.mjs --script tools/scenarios/zombies.mjs --out shots/zombies-team/z.png --params "monde=zombies&q=low"
//   ZOMBIES_PARTS=beaute node tools/shot.mjs --script tools/scenarios/zombies.mjs --out shots/zombies-team/z.png --params "monde=zombies"
import { BOT } from './bot.mjs';

const ALL = ['vague', 'cache', 'armes', 'degats', 'chute', 'defaite', 'aube', 'budget'];

export default async ({ page, shot, ev, frames, log }) => {
  const parts = (process.env.ZOMBIES_PARTS || ALL.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
  const fails = [];
  const check = (ok, what, detail = '') => { log(ok ? '  ok  ' : '  FAIL', what, detail); if (!ok) fails.push(what); };

  // ---- exact stepping: the loop can freeze itself after n frames, and run a page-side callback after every frame
  await ev(`(() => { const g = __game, s = g.sample; g.__left = 0; g.__tick = null;
    g.sample = function () { s.call(g); if (g.__tick) g.__tick(); if (g.__left > 0 && --g.__left === 0) g.frozen = true; }; })()`);
  /** Run exactly n frames (js runs first, while frozen), then hold the frame. */
  const step = async (n, js = '') => { await ev(`${js}; __game.__left = ${n}; __game.frozen = false`); await page.waitForFunction(() => window.__game.frozen, null, { timeout: 600_000, polling: 40 }); };
  const run = () => ev(`__game.__left = 0; __game.frozen = false`);
  /** Let the game run until `cond` (page expression) holds or `max` more frames were drawn. Returns cond's last value. */
  const until = async (cond, max) => {
    await ev(`__game.__left = 0; __game.frozen = false`);
    const f0 = await ev(`__game.frame`);
    await page.waitForFunction(([c, f]) => { try { return !!(0, eval)(c) || window.__game.frame >= f; } catch { return false; } }, [cond, f0 + max], { timeout: 900_000, polling: 100 });
    return ev(cond);
  };
  const Z = (js) => ev(`__zombies.${js}`);
  const st = () => Z('state()');
  const evCount = (type, detail) => ev(`__zombies.events.filter((e) => e[1] === '${type}'${detail !== undefined ? ` && e[2] === '${detail}'` : ''}).length`);
  const fresh = async () => {
    await run();
    await ev(`__game.ctx.zombies.restart(); __zombies.freeze(false); __zombies.noSpawn(false); __zombies.invincible(false); __game.__tick = null; __game.cam()`);
    await frames(3);
  };
  // the fighter: whenever a zombie is close enough, press attack (one press, the weapon's cadence does the rest)
  const FIGHTER = `__game.__tick = () => { const p = __game.ctx.player.position; const w = __game.ctx.zombies.weapon;
    const reach = w === 'arbalete' || w === 'baton' ? 14 : w === 'hache' ? 3.6 : w === 'epee' ? 3.1 : 2.4;
    for (const z of __zombies.engine.zombies) if (z.active && (z.mode === 'walk' || z.mode === 'stun') && Math.hypot(z.x - p.x, z.z - p.z) < reach && Math.abs(z.y - p.y) < 2) { __game.ctx.input.attackPressed = true; break; } }`;

  log('zombies: parts', parts.join(', '));
  check(await ev(`!!window.__zombies && !!__game.ctx.zombies && __game.ctx.world === 'zombies'`), 'zombie world loaded, ctx.zombies + window.__zombies present');
  await ev(`__game.setTimeOfDay(1)`);

  // =========================================================================== vague
  if (parts.includes('vague')) {
    log('— vague: the first wave, fought with the attack button');
    await fresh();
    const c0 = await ev(`__game.ctx.economy.coins`);
    let s = await st();
    check(s.phase === 'playing' && s.wave === 0 && s.stage === 'calme' && s.hearts === 5 && Math.abs(s.countdown - 25) < 1, 'start: calm before wave 1, 25 s, 5 hearts', JSON.stringify(s));
    check(s.tod === 1, 'deep night at the start (timeOfDayTarget 1)');
    await Z('skipCalm()'); await ev(FIGHTER);
    await until(`__zombies.state().wave === 1 && __zombies.state().stage === 'vague'`, 40);
    s = await st();
    check(s.wave === 1 && s.stage === 'vague' && s.left === 6, 'wave 1 starts with 6 zombies to beat', `left ${s.left}`);
    await until(`__zombies.state().alive >= 2`, 600);
    const spawns = await ev(`__zombies.list().map((z) => z.p)`);
    log('       spawned at', JSON.stringify(spawns));
    await until(`__zombies.events.filter((e) => e[1] === 'zombie:hit').length >= 2`, 1500);
    await shot('vague-combat');
    const done = await until(`__zombies.state().wave === 1 && __zombies.state().stage === 'calme' || __zombies.state().hearts === 0`, 3000);
    s = await st();
    const hits = await evCount('zombie:hit', 'poings'), att = await evCount('player:attack', 'poings');
    check(done && s.stage === 'calme' && s.hearts > 0, 'wave 1 cleared by punching', `${att} punches, ${hits} hits, hearts ${s.hearts}, run ${s.runTime} s`);
    check(s.defeated >= 6 && (await evCount('zombies:cleared')) === 1, '6 zombies defeated, zombies:cleared once', `defeated ${s.defeated}`);
    check(Math.abs(s.countdown - 15) < 1.5 && s.tod === 0.85, 'calm of 15 s, the sky one step toward day (0.85)', `countdown ${s.countdown}, tod ${s.tod}`);
    await until(`__game.ctx.economy.inFlight === 0`, 120);
    const c1 = await ev(`__game.ctx.economy.coins`);
    check(c1 - c0 === 6 + 10, 'coins: 1 per zombie + 10 for the wave', `${c0} → ${c1}`);
    await ev(`__game.__tick = null`);
  }

  // =========================================================================== cache
  if (parts.includes('cache')) {
    log('— cache: walking into the sword rack with the keyboard');
    await fresh();
    await Z('noSpawn(true)');
    const c = await ev(`__game.ctx.level.zombies.caches.find((k) => k.weapon === 'epee')`);
    // start 9 m away on the same island, then let the bot walk in
    await ev(`(() => { const c = ${JSON.stringify(c.position)}; const y = __zombies.engine.groundAt(c[0] - 9, c[1] + 6, c[2], 20); __game.teleport(c[0] - 9, (isFinite(y) ? y : c[1]) + 0.05, c[2], Math.PI / 2); })()`);
    await frames(6);
    const near = await st();
    check(near.hint && near.hint.id === 'w_epee', 'hint points at the nearest rack', JSON.stringify(near.hint));
    await ev(BOT);
    await ev(`__bot.run([{ do: 'gotoUntil', x: ${c.position[0]}, z: ${c.position[2]}, until: () => __game.ctx.zombies.weapon === 'epee', timeout: 30 }])`);
    await until(`__bot.done`, 900);
    const b = await ev(`({ done: __bot.done, failed: __bot.failed })`);
    const s = await st();
    check(!b.failed && s.weapon === 'epee' && s.weapons.includes('epee') && s.caches.includes('w_epee'), 'rack reached on foot: the sword is in hand', JSON.stringify({ ...b, weapon: s.weapon }));
    check((await evCount('weapon:found', 'epee')) === 1, 'weapon:found emitted once');
    const held = await ev(`(() => { let m = null; __game.ctx.scene.traverse((o) => { if (o.name === 'hero-weapon-epee') m = o; }); return m ? { visible: m.visible, parent: m.parent?.name } : null; })()`);
    check(held && held.visible, "the sword is drawn in the hero's hand", JSON.stringify(held));
    await frames(8);
    await shot('cache-epee');
  }

  // =========================================================================== armes
  if (parts.includes('armes')) {
    log('— armes: every weapon lands a hit');
    await fresh();
    await Z('noSpawn(true)'); await Z('invincible(true)'); await Z(`give('all')`);
    const sp = await ev(`__game.ctx.level.spawn`);
    for (const [w, d] of [['poings', 1.5], ['epee', 2], ['hache', 2.2], ['arbalete', 8], ['baton', 9]]) {
      await ev(`__game.teleport(${sp.position[0]}, ${sp.position[1]} + 0.05, ${sp.position[2]}, ${sp.yaw}); __game.ctx.zombies.selectWeapon('${w}')`);
      await frames(4);
      const slot = await ev(`(() => { const p = __game.ctx.player.position, y = __game.ctx.player.yaw; return __zombies.spawnAt('costaud', p.x + Math.sin(y) * ${d}, p.z + Math.cos(y) * ${d}); })()`);
      await Z('freeze(true)');
      await frames(3);
      const h0 = await evCount('zombie:hit', w);
      await step(1, `__game.ctx.input.attackPressed = true`);
      await until(`__zombies.events.filter((e) => e[1] === 'zombie:hit' && e[2] === '${w}').length > ${h0}`, 80);
      const hp = await ev(`__zombies.engine.zombies[${slot}].hp`);
      check((await evCount('zombie:hit', w)) > h0, `${w} hits`, `costaud hp 10 → ${+hp.toFixed(2)}`);
      if (w === 'baton') await shot('armes-baton');
      await Z('killAll()'); await frames(20);
    }
  }

  // =========================================================================== degats
  if (parts.includes('degats')) {
    log('— degats: a touch, the blink, a potion');
    await fresh();
    await Z('noSpawn(true)');
    const pot = await ev(`__game.ctx.level.zombies.potions[0]`);
    // fight near the potion stand, 6 m away from it
    await ev(`(() => { const q = ${JSON.stringify(pot.position)}; const y = __zombies.engine.groundAt(q[0] + 6, q[1] + 6, q[2], 20); __game.teleport(q[0] + 6, (isFinite(y) ? y : q[1]) + 0.05, q[2], -Math.PI / 2); })()`);
    await frames(4);
    await ev(`(() => { const p = __game.ctx.player.position; __zombies.spawnAt('normal', p.x, p.z + 2.2); })()`);
    await until(`__zombies.state().hearts < 5`, 300);
    let s = await st();
    check(s.hearts === 4 && s.invincible > 0.5, 'touched: 4 hearts left, invincible for a moment', `hearts ${s.hearts}, invincible ${s.invincible}`);
    check((await evCount('player:hurt')) === 1, 'player:hurt emitted');
    await frames(10);
    s = await st();
    check(s.hearts === 4, 'no second hit while blinking', `hearts ${s.hearts}`);
    await until(`__zombies.state().hearts < 4`, 200);
    s = await st();
    check(s.hearts === 3, 'once the blink is over, a zombie hurts again', `hearts ${s.hearts}`);
    await Z('killAll()'); await frames(10);
    await ev(BOT);
    await ev(`__bot.run([{ do: 'gotoUntil', x: ${pot.position[0]}, z: ${pot.position[2]}, until: () => __zombies.state().hearts === 4, timeout: 20 }])`);
    await until(`__bot.done`, 600);
    s = await st();
    check(s.hearts === 4 && (await evCount('player:heal')) === 1, 'the potion gives a heart back', `hearts ${s.hearts}`);
    const present = () => ev(`(() => { let m = null; __game.ctx.scene.traverse((o) => { if (o.name === 'zombies-potions') m = o; }); return m ? m.count : -1; })()`);
    // step away from the stand (a refilled flask would be drunk at once), then start the next wave
    await ev(`(() => { const q = ${JSON.stringify(pot.position)}; const y = __zombies.engine.groundAt(q[0] + 6, q[1] + 6, q[2], 20); __game.teleport(q[0] + 6, (isFinite(y) ? y : q[1]) + 0.05, q[2], -Math.PI / 2); })()`);
    await frames(3);
    const n1 = await present();
    await Z('skipCalm()'); await until(`__zombies.state().stage === 'vague'`, 40);
    const n2 = await present();
    check(n2 > n1, 'potions are back for the next wave', `flasks ${n1} → ${n2}`);
  }

  // =========================================================================== chute
  if (parts.includes('chute')) {
    log('— chute: off the edge');
    await fresh();
    await Z('noSpawn(true)');
    const at = await ev(`(() => { for (let r = 60; r < 400; r += 20) for (let a = 0; a < 6.28; a += 0.4) { const x = Math.sin(a) * r, z = Math.cos(a) * r; if (!isFinite(__zombies.engine.groundAt(x, 300, z, 700))) return [x, z]; } return null; })()`);
    check(!!at, 'found open sky to jump into', JSON.stringify(at));
    await ev(`__game.teleport(${at[0]}, 40, ${at[1]})`);
    await until(`__zombies.events.some((e) => e[1] === 'player:respawn')`, 600);
    await frames(4);
    const s = await st();
    check((await evCount('player:fall')) === 1 && (await evCount('player:respawn')) === 1, 'player:fall then player:respawn');
    check(s.hearts === 4 && s.invincible > 0, 'respawned with one heart less, blinking', `hearts ${s.hearts}, invincible ${s.invincible}`);
  }

  // =========================================================================== defaite
  if (parts.includes('defaite')) {
    log('— defaite: out of hearts, then restart');
    await fresh();
    await Z('skipCalm()'); await frames(30);
    await Z('horde(4, 5)'); await frames(4);
    await Z('hurt(5)'); await frames(30);
    let s = await st();
    const ctrl = await ev(`__game.ctx.player.controllable`);
    check(s.phase === 'lost' && s.hearts === 0 && !ctrl && (await evCount('zombies:lost')) === 1, 'lost: phase lost, hero not controllable, zombies:lost', JSON.stringify({ phase: s.phase, ctrl }));
    const cheer = await ev(`__zombies.list().filter((z) => z.mode === 'cheer').length`);
    check(cheer >= 1, 'the zombies do a little dance', `${cheer} cheering`);
    await shot('defaite');
    await ev(`__game.ctx.zombies.restart()`); await frames(4);
    s = await st();
    check(s.phase === 'playing' && s.hearts === 5 && s.wave === 0 && s.stage === 'calme' && s.alive === 0 && (await ev(`__game.ctx.player.controllable`)) && s.weapons.length === 1,
      'restart(): playing, 5 hearts, calm before wave 1, nobody around, back to fists', JSON.stringify(s));
  }

  // =========================================================================== aube
  if (parts.includes('aube')) {
    log('— aube: five waves until dawn');
    await fresh();
    await Z('invincible(true)');
    const c0 = await ev(`__game.ctx.economy.coins`);
    const tods = [];
    for (let w = 1; w <= 5; w++) {
      await Z('skipCalm()');
      await until(`__zombies.state().wave === ${w} && __zombies.state().stage === 'vague'`, 40);
      await until(`__zombies.state().alive >= 1`, 200);
      await Z('finishWave()');
      await until(`__zombies.state().stage !== 'vague'`, 120);
      const s = await st(); tods.push(s.tod);
      if (w === 3) await shot('aube-mi-nuit');
    }
    const s = await st();
    check(JSON.stringify(tods) === JSON.stringify([0.85, 0.7, 0.55, 0.4, 0]), 'the sky steps toward day after every wave', JSON.stringify(tods));
    check(s.phase === 'won' && s.stage === 'aube' && (await evCount('zombies:won')) === 1 && !(await ev(`__game.ctx.player.controllable`)), 'dawn: won, zombies:won, hero still', JSON.stringify({ phase: s.phase, stage: s.stage }));
    await until(`__game.ctx.economy.inFlight === 0`, 200);
    const c1 = await ev(`__game.ctx.economy.coins`);
    check(c1 - c0 >= 5 * 10 + 50, 'coins for every wave and the dawn bonus', `${c0} → ${c1}`);
    await frames(40);
    await shot('aube');
  }

  // =========================================================================== budget
  if (parts.includes('budget')) {
    log('— budget: 12 zombies around the hero, everything going');
    await fresh();
    await Z('noSpawn(true)'); await Z('invincible(true)'); await Z(`give('all')`);
    const tier = await ev(`__game.ctx.quality.tier`);
    const sp = await ev(`__game.ctx.level.spawn`);
    await ev(`__game.teleport(${sp.position[0]}, ${sp.position[1]} + 0.05, ${sp.position[2]}, ${sp.yaw})`); await frames(4);
    await Z(`horde(12, 4.5, ['normal', 'rapide', 'normal', 'costaud'])`);
    await Z('freeze(true)');
    await frames(10);
    const worst = { drawCalls: 0, triangles: 0, view: '' };
    let ours = null;
    const views = [['chase', null], ['over-town', [0, 1]], ['back', [Math.PI, 1]], ['side', [Math.PI / 2, 1]]];
    for (const [name, v] of views) {
      if (v) await ev(`(() => { const p = __game.ctx.player.position; const a = __game.ctx.player.yaw + ${v[0]}; __game.cam(p.x - Math.sin(a) * 7, p.y + 3.2, p.z - Math.cos(a) * 7, p.x + Math.sin(a) * 6, p.y + 1, p.z + Math.cos(a) * 6); })()`);
      else await ev(`__game.cam()`);
      // a fireball and a sword blow in flight while measuring
      await ev(`__game.ctx.zombies.selectWeapon('${name === 'side' ? 'epee' : 'baton'}')`);
      await step(1, `__game.ctx.input.attackPressed = true`);
      await step(3);
      const i = await ev(`__game.info()`);
      const b = await ev(`__game.breakdown()`);
      const mine = Object.entries(b).filter(([k]) => /^(zombies|fx|hero)$/.test(k) || k.startsWith('zombies')).reduce((a, [k, e]) => (a[k] = e, a), {});
      log(`       ${name}: ${i.drawCalls} draw calls, ${i.triangles} triangles`, JSON.stringify(mine));
      if (i.drawCalls > worst.drawCalls || i.triangles > worst.triangles) { worst.drawCalls = Math.max(worst.drawCalls, i.drawCalls); worst.triangles = Math.max(worst.triangles, i.triangles); worst.view = name; }
      if (name === 'chase') ours = mine;
      await shot(`budget-${name}`);
    }
    await run();
    check(tier === 'low', 'measured at the low tier', tier);
    check(worst.drawCalls <= 150 && worst.triangles <= 340_000, 'whole frame within 150 draw calls / 340k triangles', `${worst.drawCalls} / ${worst.triangles} (${worst.view})`);
    // our share, both passes: draw the scene with only our meshes visible
    const share = await ev(`(async () => {
      const g = __game, ctx = g.ctx, hidden = [];
      const ours = (o) => /^(zombies|fx-z|hero-weapon)/.test(o.name);
      ctx.scene.traverse((o) => { if (o.isMesh || o.isInstancedMesh || o.isSprite || o.isPoints || o.isLine) { if (!ours(o) && o.visible) { o.visible = false; hidden.push(o); } } });
      await new Promise((r) => { const f0 = g.frame; const t = () => g.frame >= f0 + 2 ? r() : requestAnimationFrame(t); t(); });
      const i = g.info();
      for (const o of hidden) o.visible = true;
      return { drawCalls: i.drawCalls, triangles: i.triangles };
    })()`);
    log('       zombies + weapons + effects alone (scene minus everything else, post FX included):', JSON.stringify(share));
    check(share.triangles <= 80_000, 'our share within ~80k triangles', `${share.triangles}`);
    check(share.drawCalls <= 40 + 12, 'our share within ~40 draw calls (+ the post-FX passes that remain)', `${share.drawCalls}`);
    void ours;
  }

  // =========================================================================== beaute
  if (parts.includes('beaute')) {
    log('— beaute');
    await fresh();
    // no tutorial tip over the pictures
    await ev(`(() => { const s = document.createElement('style'); s.textContent = '.cp-hint { display: none !important; }'; document.head.appendChild(s); })()`);
    await Z('noSpawn(true)'); await Z('invincible(true)');
    await ev(`__game.setTimeOfDay(1)`);
    const sp = await ev(`__game.ctx.level.spawn`);
    // a weapon rack, glinting, before anything is taken
    const c = await ev(`__game.ctx.level.zombies.caches.find((k) => k.weapon === 'epee').position`);
    await ev(`__game.cam(${c[0] - 3.2}, ${c[1] + 1.9}, ${c[2] + 2.6}, ${c[0]}, ${c[1] + 1.1}, ${c[2]})`); await frames(12);
    await shot('beaute-rack');
    await Z(`give('all')`);
    await ev(`__game.teleport(${sp.position[0]}, ${sp.position[1]} + 0.05, ${sp.position[2]}, ${sp.yaw}); __game.cam()`); await frames(4);
    await Z(`horde(10, 6.5, ['normal', 'rapide', 'normal', 'costaud', 'normal'])`);
    await frames(30);
    await Z('freeze(true)');
    await ev(`(() => { const p = __game.ctx.player.position, a = __game.ctx.player.yaw; __game.cam(p.x - Math.sin(a) * 7.5 + Math.cos(a) * 1.5, p.y + 3.4, p.z - Math.cos(a) * 7.5 - Math.sin(a) * 1.5, p.x + Math.sin(a) * 4, p.y + 0.8, p.z + Math.cos(a) * 4); })()`);
    await frames(6);
    await shot('beaute-horde');
    await ev(`__game.ctx.zombies.selectWeapon('baton')`); await frames(3);
    await step(1, `__game.ctx.input.attackPressed = true`);
    for (let i = 0; i < 6; i++) { await step(2); if (await ev(`__zombies.events.some((e) => e[1] === 'zombie:hit' && e[2] === 'baton')`)) break; }
    await step(1); await shot('beaute-boule-de-feu');
    await step(10); await shot('beaute-pouf');
    await run(); await frames(20);
    await ev(`__game.ctx.zombies.selectWeapon('epee')`); await frames(6);
    await ev(`(() => { const p = __game.ctx.player.position, a = __game.ctx.player.yaw; __game.cam(p.x + Math.sin(a) * 1.7 - Math.cos(a) * 0.9, p.y + 1.45, p.z + Math.cos(a) * 1.7 + Math.sin(a) * 0.9, p.x, p.y + 1.05, p.z); })()`);
    await frames(6);
    await shot('beaute-epee');
    await run();
    // the Mage holds the same weapons (KayKit hand slot)
    await ev(`__game.setHero('mage')`); await frames(20);
    await ev(`__game.ctx.zombies.selectWeapon('hache')`); await frames(6);
    await shot('beaute-mage-hache');
    await ev(`__game.ctx.zombies.selectWeapon('arbalete')`); await frames(6);
    await shot('beaute-mage-arbalete');
    await ev(`__game.setHero('fidele')`); await frames(10);
  }

  await run();
  log(fails.length ? `zombies: ${fails.length} FAILED — ${fails.join(' · ')}` : 'zombies: all checks passed');
};
