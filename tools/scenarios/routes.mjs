// More real-input routes (keyboard bot, see bot.mjs):
//   bridge : spawn → rope bridge b_market → market island on foot (crystal c_bridge on the way), and back up the bridge
//   stones : citadel south rim → three stepping stones (jumps) → gardens, pick c_step on the way
//   garden : gardens → updraft u_garden → glide back to the citadel
//   mage   : mage rock → updraft u_mage → glide back to the citadel
//   mill   : spawn → bridge b_mill → mill island on foot
//   (add `powers=all` to the params to run them with every shop power on)
//   node tools/shot.mjs --script tools/scenarios/routes.mjs --out shots/integration/routes/x.png --size 640x360 --params "q=low&routes=bridge,stones&tag=gl"
import { BOT } from './bot.mjs';

export default async ({ page, shot, ev, sleep, frames, info, log }) => {
  const q = new URL(page.url()).searchParams;
  const tag = q.get('tag') ?? 'r';
  const routes = (q.get('routes') ?? 'bridge,mill,stones,garden,mage').split(',');
  await ev(BOT);
  // `powers=all`: every shop power switched on (Bottes de vent, Plume de nuage, Double saut, Boussole) — the routes must
  // still pass (docs/design/boutique.md: « scenarios must pass with all powers and with none »).
  if (q.get('powers') === 'all') { await ev(`__game.unlockAll()`); log('powers', JSON.stringify(await ev(`__game.wallet().mods`))); }
  const L = await ev(`JSON.parse(JSON.stringify(__game.ctx.level))`);
  const isl = (id) => L.islands.find((i) => i.id === id);
  const run = async (label, plan, shots = []) => {
    await ev(`__bot.events.length = 0; __bot.log.length = 0; __bot.run([${plan.join(',')}])`);
    let k = 0, maxStep = 0, minY = 1e9;
    for (;;) {
      const s = await ev(`({ done: __bot.done, failed: __bot.failed, i: __bot.i, st: __player.state() })`);
      for (const sh of shots) if (!sh.taken && sh.when(s)) { sh.taken = true; await shot(`${tag}-${sh.name}`); }
      minY = Math.min(minY, s.st.p[1]);
      if (s.done) {
        log(label, s.failed ? 'FAILED: ' + s.failed : 'ok', JSON.stringify(s.st.p), 'island', s.st.island, s.st.grounded ? 'grounded' : 'air');
        log('   events', JSON.stringify(await ev(`__bot.events`)));
        log('   botlog', JSON.stringify(await ev(`__bot.log`)));
        return !s.failed;
      }
      if (++k % 40 === 0) log('  …', label, 'step', s.i, JSON.stringify(s.st.p));
      await frames(2);
    }
  };
  const tp = (x, y, z, yaw = 0) => ev(`__game.teleport(${x}, ${y}, ${z}, ${yaw})`);

  for (const r of routes) {
    if (r === 'bridge' || r === 'mill') {
      const b = L.bridges[r === 'bridge' ? 0 : 1], to = isl(r === 'bridge' ? 'market' : 'mill');
      await tp(...L.spawn.position, L.spawn.yaw); await frames(3);
      const ok = await run(`${r}: citadel → ${to.id} on foot`, [
        `{ do: 'goto', name: 'plaza', x: ${b.from[0] * 0.42}, z: ${b.from[2] * 0.42 + 2}, tol: 1.2, timeout: 30 }`,
        // toward the market bridge, the free lane north of the tavern (a straight line clips the stacked barrels at
        // (12.5, -2.5) and the bot, which steers in 8 directions, can stay stuck against them)
        ...(r === 'bridge' ? [`{ do: 'goto', name: 'lane', x: 12, z: -4.4, tol: 1, timeout: 30 }`] : []),
        `{ do: 'goto', name: 'bridge mouth', x: ${b.from[0]}, z: ${b.from[2]}, tol: 0.8, timeout: 30 }`,
        `{ do: 'goto', name: 'mid span', x: ${(b.from[0] + b.to[0]) / 2}, z: ${(b.from[2] + b.to[2]) / 2}, tol: 0.8, timeout: 30 }`,
        `{ do: 'goto', name: 'far mouth', x: ${b.to[0]}, z: ${b.to[2]}, tol: 0.8, timeout: 30 }`,
        `{ do: 'goto', name: 'island centre', x: ${to.respawn[0]}, z: ${to.respawn[2]}, tol: 1.2, timeout: 30 }`,
      ], [{ name: `${r}-mid`, when: (s) => s.i === 3 }]);
      const i = await info();
      log(`   → on ${i.player.island}, collected ${i.collected}`, ok && i.player.island === to.id ? 'PASS' : 'FAIL');
      if (r === 'bridge') {
        const ok2 = await run('bridge: market → citadel on foot (uphill)', [
          `{ do: 'goto', name: 'far mouth', x: ${b.to[0]}, z: ${b.to[2]}, tol: 0.8, timeout: 30 }`,
          `{ do: 'goto', name: 'bridge mouth', x: ${b.from[0]}, z: ${b.from[2]}, tol: 0.8, timeout: 40 }`,
          `{ do: 'goto', name: 'lane', x: 12, z: -4.4, tol: 1, timeout: 30 }`,
          `{ do: 'goto', name: 'plaza', x: 8, z: 4, tol: 1.5, timeout: 30 }`,
        ]);
        const j = await info();
        log(`   → on ${j.player.island}`, ok2 && j.player.island === 'citadel' ? 'PASS' : 'FAIL');
      }
    }
    if (r === 'stones') {
      const s1 = isl('step1'), s2 = isl('step2'), s3 = isl('step3'), g = isl('garden');
      // start on the citadel's south rim, facing the first stone
      const d = Math.hypot(s1.x, s1.z), ux = s1.x / d, uz = s1.z / d;
      await tp(ux * 20, 60.05, uz * 20, Math.atan2(ux, uz)); await frames(3);
      const hop = (a, b, name) => [
        // run to the edge facing the next stone, jump at the lip, steer in the air, wait for the landing
        `{ do: 'gotoUntil', name: 'run-up to ${name}', x: ${b.x}, z: ${b.z}, until: (p) => !p.grounded || Math.hypot(p.position.x - ${a.x}, p.position.z - ${a.z}) > ${a.edge}, timeout: 20 }`,
        `{ do: 'jump', name: 'jump to ${name}', hold: 14 }`,
        `{ do: 'gotoUntil', name: 'fly to ${name}', x: ${b.x}, z: ${b.z}, until: (p) => p.grounded && __bot.frames > __bot.jumpFrame + 6, timeout: 12 }`,
      ];
      await ev(`Object.defineProperty(__bot, 'jumpFrame', { get() { return this._jf || 0; }, set(v) { this._jf = v; }, configurable: true }); __game.ctx.events.on('player:jump', () => { __bot.jumpFrame = __bot.frames; })`);
      const citadel = { x: 0, z: 0, edge: 26.2 };
      const ok = await run('stones: citadel → step1 → step2 → step3 → garden', [
        ...hop(citadel, s1, 'step1'),
        `{ do: 'goto', name: 'centre step1', x: ${s1.x}, z: ${s1.z}, tol: 0.7, timeout: 8 }`,
        ...hop({ x: s1.x, z: s1.z, edge: 2.2 }, s2, 'step2'),
        `{ do: 'goto', name: 'centre step2', x: ${s2.x}, z: ${s2.z}, tol: 0.7, timeout: 8 }`,
        ...hop({ x: s2.x, z: s2.z, edge: 2.2 }, s3, 'step3'),
        `{ do: 'goto', name: 'centre step3', x: ${s3.x}, z: ${s3.z}, tol: 0.7, timeout: 8 }`,
        ...hop({ x: s3.x, z: s3.z, edge: 2.2 }, { x: g.x, z: g.z }, 'garden'),
        `{ do: 'sleep', t: 0.4 }`,
      ], [{ name: 'stones-1', when: (s) => s.i === 4 }, { name: 'stones-2', when: (s) => s.i === 8 }]);
      const i = await info();
      log(`   → on ${i.player.island}, c_step ${await ev(`__game.ctx.game.collected.has('c_step')`)}`, ok && i.player.island === 'garden' ? 'PASS' : 'FAIL');
    }
    if (r === 'garden' || r === 'mage') {
      const from = isl(r), u = L.updrafts.find((x) => x.id === 'u_' + r);
      await tp(from.respawn[0], from.respawn[1] + 0.05, from.respawn[2], 0); await frames(3);
      const ok = await run(`${r}: updraft ${u.id} → glide back to the citadel`, [
        `{ do: 'gotoUntil', name: 'enter updraft', x: ${u.base[0]}, z: ${u.base[2]}, until: (p) => p.inUpdraft, timeout: 25 }`,
        `{ do: 'wait', name: 'ride', until: (p) => p.position.y > ${u.base[1] + u.height - 3}, timeout: 30 }`,
        `{ do: 'land', name: 'glide to citadel', x: 6, z: 10, r: 3, timeout: 60 }`,
        `{ do: 'sleep', t: 0.4 }`,
      ], [{ name: `${r}-updraft`, when: (s) => s.st.inUpdraft && s.st.p[1] > u.base[1] + 12 }, { name: `${r}-return`, when: (s) => s.i === 2 && s.st.gliding && Math.hypot(s.st.p[0], s.st.p[2]) < 45 }]);
      const i = await info();
      log(`   → on ${i.player.island} at y=${i.player.p[1]}`, ok && i.player.island === 'citadel' && i.player.p[1] > 59 ? 'PASS' : 'FAIL');
    }
  }
};
