// The hero who flies with his own wings (HeroInfo.wings) against one who uses the shared glider: no canopy in his scene
// whatever sail is worn, the wings open and fold with the flight, the words and the button speak of wings, the flight
// itself (speed, sink rate) is the same as anyone's, the weapon in hand stays visible; and the other hero still flies
// under the canopy after swapping back and forth.
//   node tools/shot.mjs --script tools/scenarios/hero-wings.mjs --params "hero=aile&q=low" --out shots/<dir>/x.png [--device mobile]
export default async ({ shot, ev, frames, log }) => {
  const fails = [];
  const check = (ok, what, detail = '') => { log(ok ? '  ok  ' : '  FAIL', what, detail); if (!ok) fails.push(what); };
  const probe = () => ev(`(() => { let canopy = 0, drawn = 0; __game.ctx.scene.traverse((o) => { if (o.name === 'glider') { canopy++; let v = o.visible; for (let p = o.parent; p; p = p.parent) v = v && p.visible; if (v) drawn++; } });
    const s = __player.state(), h = __player.hero, V = __game.ctx.camera.position.clone(), a = h.getAnchor('wingTipL', V.clone()), b = h.getAnchor('wingTipR', V.clone());
    return { hero: s.hero, canopy, drawn, gliding: s.gliding, grounded: s.grounded, amount: +h.gliderAmount.toFixed(3), span: +a.distanceTo(b).toFixed(2), v: s.v, label: matchMedia('(pointer: coarse)').matches ? document.querySelector('.cp-jump-label')?.textContent ?? '' : '', wingsIcon: !!document.querySelector('.cp-jump-ico.b path[d^="M32 24"]') }; })()`);
  const fly = async () => {
    await ev(`__game.teleport(6, 110, 14, 0.57); __player.autopilot = (i) => { i.move.x = 0; i.move.y = 1; i.jumpHeld = true; }`);
    const spans = [];
    for (let i = 0; i < 12; i++) { await frames(5); spans.push((await probe()).span); }
    return { ...(await probe()), spans };
  };
  const land = async () => { await ev(`__player.autopilot = null; __game.teleport(6, 60.05, 14, -2.57)`); await frames(45); return probe(); };

  await ev(`__game.setHero('aile')`); await frames(4);
  for (const id of ['voile:dragon', 'sillage:etoiles']) await ev(`(() => { try { const e = __game.ctx.economy; e.grant?.('${id}'); e.equip('${id}'); } catch {} })()`);
  const rest = await land();
  check(rest.canopy === 0 && rest.amount === 0, 'standing: no canopy in the scene, wings folded', `amount ${rest.amount}, span ${rest.span} m`);
  const a = await fly();
  await shot('wings-flight');
  check(a.gliding && a.canopy === 0, 'flying: still no canopy', `amount ${a.amount}`);
  check(a.span > 2.8 && Math.abs(a.amount - 1) < 0.1, 'wings spread', `${a.span} m from tip to tip`);
  check(Math.max(...a.spans) - Math.min(...a.spans) > 0.1, 'they beat', a.spans.join(' '));
  if (a.label) check(a.label === 'Voler' && a.wingsIcon, 'the button says « Voler » with wings', a.label);
  const back = await land();
  check(back.grounded && back.amount === 0 && back.span < a.span * 0.75, 'landed: wings folded again', `span ${back.span} m`);

  for (let round = 1; round <= 2; round++) {
    await ev(`__game.setHero('fidele')`); await frames(4); await land();
    const f = await fly();
    if (round === 1) await shot('canopy-flight');
    check(f.gliding && f.canopy === 1 && f.drawn === 1, `round ${round}: Le Fidèle flies under his canopy`, `amount ${f.amount}`);
    if (f.label) check(f.label === 'Planer' && !f.wingsIcon, `round ${round}: his button says « Planer »`, f.label);
    const hs = (p) => Math.hypot(p.v[0], p.v[2]);
    if (round === 1) check(Math.abs(hs(f) - hs(a)) < 0.6 && Math.abs(f.v[1] - a.v[1]) < 0.6, 'same flight for both', `${hs(a).toFixed(1)} / ${hs(f).toFixed(1)} m/s, sink ${a.v[1]} / ${f.v[1]}`);
    await ev(`__game.setHero('aile')`); await frames(14);
    const g = await probe();
    check(g.canopy === 0 && g.gliding && g.amount > 0.8, `round ${round}: swapped in mid-air, on his wings at once`, `amount ${g.amount}, span ${g.span}`);
  }
  await ev(`__player.autopilot = null`);
  if (fails.length) throw new Error(`${fails.length} failed: ${fails.join(' | ')}`);
};
