// Runtime hero swap: Le Fidèle ↔ the Mage ten times on the ground, while running, in mid-glide, concurrent calls,
// unknown key, the studio round trip — checks that position and state survive, that exactly one hero is in the scene,
// that GPU memory (renderer.info.memory) does not grow from one cycle to the next, and (through tools/shot.mjs) that
// nothing is written to the console. Works from either starting hero (`--params "hero=mage"`).
//   node tools/shot.mjs --script tools/scenarios/hero-swap.mjs --out shots/<dir>/x.png --size 640x360 [--backend webgpu]
export default async ({ shot, ev, frames, log }) => {
  const fails = [];
  const check = (ok, what, detail = '') => { log(ok ? '  ok  ' : '  FAIL', what, detail); if (!ok) fails.push(what); };
  const KEYS = await ev(`__game.heroes().map((h) => h.key)`);
  check(KEYS.join() === 'fidele,mage,farceur,sorciere,samourai,poupee,canonnier,aile', 'catalogue: Le Fidèle first, then the others in order', JSON.stringify(await ev(`__game.heroes()`)));
  const probe = () => ev(`(() => { const g = __game, P = __player, m = g.ctx.render.renderer.info.memory; let roots = 0; g.ctx.scene.traverse((o) => { if (o.name === 'player') roots++; });
    return { hero: g.hero(), roots, same: g.ctx.player.object === P.hero.root, inScene: P.hero.root.parent === g.ctx.scene, st: P.state(), amount: +P.hero.gliderAmount.toFixed(2),
      rootPos: P.hero.root.position.toArray().map((v) => +v.toFixed(2)), geometries: m.geometries, textures: m.textures, pivot: P.rig.pivotHeight }; })()`);
  await ev(`window.__heroEvents = []; __game.ctx.events.on('player:hero', (e) => __heroEvents.push(e.previous + '>' + e.key))`);
  await ev(`__game.teleport(6, 60.05, 14, -2.57)`); await frames(8);
  const first = await probe();
  check(first.roots === 1 && first.same && first.inScene, `initial hero '${first.hero}' is on stage`);

  const other = (k) => KEYS.find((x) => x !== k);

  // ---- ten swaps standing: there and back five times
  const swapTo = async (k) => {
    const before = await probe();
    await ev(`__game.setHero('${k}')`); await frames(4);
    const p = await probe();
    check(p.hero === k && p.roots === 1 && p.same && p.inScene, `swap → ${k}`, `roots ${p.roots} · geometries ${p.geometries} · textures ${p.textures}`);
    check(Math.hypot(p.st.p[0] - before.st.p[0], p.st.p[1] - before.st.p[1], p.st.p[2] - before.st.p[2]) < 0.01 && p.st.grounded, `  position kept (${p.st.p})`);
  };
  const start = first.hero;
  await swapTo(other(start)); await swapTo(start);
  const afterOne = await probe();
  for (let i = 0; i < 4; i++) { await swapTo(other(start)); await swapTo(start); }
  const afterFive = await probe();
  check(afterFive.geometries === afterOne.geometries && afterFive.textures === afterOne.textures, 'no GPU leak over 8 more swaps (10 in all)',
    `geometries ${afterOne.geometries} → ${afterFive.geometries}, textures ${afterOne.textures} → ${afterFive.textures} (boot: ${first.geometries} / ${first.textures})`);
  check((await ev(`__heroEvents.length`)) === 10, 'player:hero emitted once per swap', JSON.stringify(await ev(`__heroEvents.slice(0, 4)`)));
  check((await ev(`(() => { try { return localStorage.getItem('cite-perchee:heros'); } catch { return '${start}'; } })()`)) === start, 'choice remembered (localStorage)');

  // ---- while running
  await ev(`__player.autopilot = (input) => { input.move.x = 0; input.move.y = 1; }`); await frames(8);
  await ev(`__game.setHero('${other(start)}')`); await frames(6);
  let p = await probe();
  check(p.hero === other(start) && Math.hypot(p.st.v[0], p.st.v[2]) > 6, 'swap while running keeps the speed', `v ${p.st.v}`);

  // ---- in mid-glide: the new hero must come with its glider open
  await ev(`__game.teleport(6, 84, 14, 0.57); __player.autopilot = (input) => { input.move.x = 0; input.move.y = 1; input.jumpHeld = true; }`); await frames(30);
  p = await probe();
  check(p.st.gliding && p.amount > 0.8, 'gliding before the swap', `amount ${p.amount}`);
  await ev(`__game.setHero('${start}')`); await frames(14);
  p = await probe();
  check(p.hero === start && p.st.gliding && p.amount > 0.8 && p.roots === 1, 'swap in mid-glide: still gliding, wing open', `amount ${p.amount}`);
  check(Math.hypot(p.rootPos[0] - p.st.p[0], p.rootPos[2] - p.st.p[2]) < 1.5, '  model follows the controller');
  await shot('swap-glide');
  await ev(`__player.autopilot = null; __game.teleport(6, 60.05, 14, -2.57)`); await frames(4);
  await ev(`__game.setHero('${start}')`); await frames(6);
  // The first glide of a session uploads a couple of gameplay meshes: new baseline, with the same hero as at the end
  // (the two heroes do not own the same number of geometries and textures).
  const afterGlide = await probe();

  // ---- concurrent calls resolve in order, the last one wins; an unknown key rejects and changes nothing
  await ev(`Promise.all([__game.setHero('${start}'), __game.setHero('${other(start)}'), __game.setHero('${start}')])`); await frames(4);
  p = await probe();
  check(p.hero === start && p.roots === 1, 'three calls at once → the last one wins, one hero in the scene');
  const err = await ev(`__game.setHero('licorne').then(() => 'resolved', (e) => 'rejected: ' + e.message)`);
  check(/^rejected/.test(err) && (await ev(`__game.hero()`)) === start, 'unknown key rejects', err);

  // ---- studio round trip
  const before = await probe();
  await ev(`__player.studio.enter(); __player.studio.pose('glide', 30)`); await frames(3);
  await ev(`__game.setHero('${other(start)}')`); await frames(3);
  await ev(`__player.studio.exit()`); await frames(4);
  p = await probe();
  check(p.hero === other(start) && p.amount === 0 && Math.hypot(p.rootPos[0] - before.st.p[0], p.rootPos[1] - before.st.p[1], p.rootPos[2] - before.st.p[2]) < 0.05 && p.st.grounded,
    'studio (with a swap inside) gives the hero back where it stood', `root ${p.rootPos}`);
  check((await ev(`__game.ctx.uiRoot.style.visibility`)) !== 'hidden' && (await ev(`__game.ctx.scene.children.filter((o) => !o.visible && /^(world|city)/.test(o.name)).length`)) === 0, '  world and HUD are back');
  await ev(`__game.setHero('${start}')`); await frames(6);
  await shot('swap-end');
  const end = await probe();
  check(end.geometries === afterGlide.geometries && end.textures === afterGlide.textures, 'no GPU leak after the glide swap, the concurrent swaps and the studio',
    `geometries ${afterGlide.geometries} → ${end.geometries}, textures ${afterGlide.textures} → ${end.textures}`);
  if (fails.length) throw new Error(`hero-swap: ${fails.length} check(s) failed: ${fails.join(' | ')}`);
  log('hero-swap: all checks passed');
};
