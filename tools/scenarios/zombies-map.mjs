// « La Nuit des Zombies » map checks + beauty tour (team « monde »). Run with the zombie world:
//   node tools/shot.mjs --script tools/scenarios/zombies-map.mjs --out shots/monde/map/x.png --size 640x360 --params "monde=zombies&q=low"
// Params (all optional): parts=ground,foot,tower,chapel,tour,budget (default all but budget) · tag=zm · routes=<substring filter for foot routes>
//   ground : every cache, potion and zombie spawn stands on solid, flat, walkable ground with 1.2 m free around it
//            (raycasts in the real collision world; the crossbow cache on the watchtower platform)
//   foot   : the keyboard bot walks from the spawn to every cache / potion / spawn reachable on foot (all but the chapel
//            and the tower top), through the rope bridges
//   tower  : updraft u_guet lifts the hero onto the watchtower platform (real controller)
//   chapel : from the platform, glide to the ruined chapel and walk to the staff on the altar
//   tour   : screenshots at timeOfDay 1 (deep night), 0.5 (paling) and 0 (sunrise)
//   budget : draw calls / triangles from heavy viewpoints (whole frame; run with q=low)
// Prints PASS / FAIL per check and a summary line `zombies-map: N pass, M fail`.
import { BOT } from './bot.mjs';

export default async ({ page, shot, ev, frames, info, log }) => {
  const q = new URL(page.url()).searchParams;
  const tag = q.get('tag') ?? 'zm';
  const parts = (q.get('parts') ?? 'ground,foot,tower,chapel,tour').split(',');
  const filter = q.get('routes') ?? '';
  const L = await ev(`JSON.parse(JSON.stringify(__game.ctx.level))`);
  const Z = L.zombies;
  if (!Z) { log('not the zombie world (add monde=zombies)', 'FAIL'); return; }
  let pass = 0, fail = 0;
  const verdict = (ok, ...msg) => { ok ? pass++ : fail++; log(ok ? 'PASS' : 'FAIL', ...msg); return ok; };
  const isl = (id) => L.islands.find((i) => i.id === id);
  const tp = (x, y, z, yaw = 0) => ev(`__game.teleport(${x}, ${y}, ${z}, ${yaw})`);
  const deg = (i, a, r) => [i.x + Math.cos((a * Math.PI) / 180) * r, i.z + Math.sin((a * Math.PI) / 180) * r];

  // ------------------------------------------------------------------------------------------------ ground
  if (parts.includes('ground')) {
    const pts = [
      ...Z.caches.map((c) => ({ id: c.id, p: c.position })),
      ...Z.potions.map((c) => ({ id: c.id, p: c.position })),
      ...Z.spawns.map((c) => ({ id: c.id, p: c.position })),
    ];
    const res = await ev(`(() => {
      const ctx = __game.ctx, V = ctx.player.position.constructor, out = {};
      const down = new V(0, -1, 0);
      for (const { id, p } of ${JSON.stringify(pts)}) {
        const hit = ctx.collision.raycast(new V(p[0], p[1] + 3, p[2]), down, 10);
        // free ring: 12 horizontal rays at knee and chest height, 1.2 m long
        let blocked = null;
        for (const h of [0.5, 1.3]) for (let k = 0; k < 12; k++) {
          const a = k / 12 * Math.PI * 2, d = new V(Math.cos(a), 0, Math.sin(a));
          const b = ctx.collision.raycast(new V(p[0], p[1] + h, p[2]), d, 1.2);
          if (b && !blocked) blocked = (a * 180 / Math.PI).toFixed(0) + '° at ' + b.distance.toFixed(2) + ' m (h ' + h + ')';
        }
        out[id] = hit ? { y: hit.point.y, ny: hit.normal.y, blocked } : { y: null, blocked };
      }
      return out;
    })()`);
    for (const { id, p } of pts) {
      const r = res[id];
      const ok = r.y !== null && Math.abs(r.y - p[1]) < 0.25 && r.ny > 0.9 && !r.blocked;
      verdict(ok, `ground ${id}`, r.y === null ? 'no ground' : `y ${r.y.toFixed(2)} (want ${p[1]}) normal ${r.ny.toFixed(2)}`, r.blocked ? 'blocked ' + r.blocked : 'free');
    }
  }

  // ------------------------------------------------------------------------------------------------ bot helpers
  await ev(BOT);
  const run = async (label, plan, shots = []) => {
    await ev(`__bot.events.length = 0; __bot.log.length = 0; __bot.run([${plan.join(',')}])`);
    for (let k = 0; ; k++) {
      const s = await ev(`({ done: __bot.done, failed: __bot.failed, i: __bot.i, st: __player.state() })`);
      for (const sh of shots) if (!sh.taken && sh.when(s)) { sh.taken = true; await shot(`${tag}-${sh.name}`); }
      if (s.done) {
        if (s.failed || q.get('verbose')) log('   ', label, s.failed ?? '', JSON.stringify(await ev(`__bot.log`)), JSON.stringify(await ev(`__bot.events`)));
        return { ok: !s.failed, st: s.st };
      }
      if (k > 4000) return { ok: false, st: s.st };
      await frames(2);
    }
  };
  const go = (x, z, name, tol = 0.9, timeout = 40) => `{ do: 'goto', name: ${JSON.stringify(name)}, x: ${x}, z: ${z}, tol: ${tol}, timeout: ${timeout} }`;

  // ------------------------------------------------------------------------------------------------ on foot
  if (parts.includes('foot')) {
    const ham = isl('hameau'), cim = isl('cimetiere'), pot = isl('potager');
    const HUB = [-2, -1];
    const bridgeTo = (id) => {
      const b = L.bridges.find((x) => Math.hypot(x.to[0] - isl(id).x, x.to[2] - isl(id).z) < isl(id).radius + 2 || Math.hypot(x.from[0] - isl(id).x, x.from[2] - isl(id).z) < isl(id).radius + 2);
      const fromHam = Math.hypot(b.from[0], b.from[2]) < ham.radius + 2;
      const [a, c] = fromHam ? [b.from, b.to] : [b.to, b.from];
      return [go(a[0], a[2], `${b.id} near mouth`, 0.8), go((a[0] + c[0]) / 2, (a[2] + c[2]) / 2, `${b.id} mid span`, 0.8), go(c[0], c[2], `${b.id} far mouth`, 0.8)];
    };
    const cimHub = [cim.x - 3, cim.z + 2], potHub = [pot.x - 1, pot.z - 1.5];
    const routes = [];
    const target = (id, p) => go(p[0], p[2], id, 0.7);
    for (const c of Z.caches) {
      if (c.id === 'w_epee') routes.push([c.id, [go(6, -4, 'square east'), target(c.id, c.position)]]);
      if (c.id === 'w_hache') { const door = deg(cim, 340, 6); routes.push([c.id, [...bridgeTo('cimetiere'), go(...cimHub, 'cemetery centre'), go(door[0], door[1], 'crypt door', 0.7), target(c.id, c.position)]]); }
    }
    for (const p of Z.potions) {
      if (p.island === 'hameau') routes.push([p.id, [go(-8, 6, 'square west'), target(p.id, p.position)]]);
      if (p.island === 'cimetiere') routes.push([p.id, [...bridgeTo('cimetiere'), go(...cimHub, 'cemetery centre'), target(p.id, p.position)]]);
      if (p.island === 'potager') routes.push([p.id, [...bridgeTo('potager'), go(...potHub, 'patch centre'), target(p.id, p.position)]]);
    }
    for (const s of Z.spawns) {
      if (s.island === 'hameau') {
        const a = (Math.atan2(s.position[2] - ham.z, s.position[0] - ham.x) * 180) / Math.PI;
        const via = Math.abs(((a - 255 + 540) % 360) - 180) < 5 ? deg(ham, 262, 13) : deg(ham, a, 13);
        // the well stands just east of the hub: go round it first toward the east side of the square
        const east = Math.abs(((a + 540) % 360) - 180) < 60 ? [go(6, -4, 'square east')] : [];
        routes.push([s.id, [...east, go(via[0], via[1], 'lane'), target(s.id, s.position)]]);
      }
      if (s.island === 'cimetiere') routes.push([s.id, [...bridgeTo('cimetiere'), go(...cimHub, 'cemetery centre'), target(s.id, s.position)]]);
      if (s.island === 'potager') routes.push([s.id, [...bridgeTo('potager'), go(...potHub, 'patch centre'), target(s.id, s.position)]]);
    }
    for (const [id, plan] of routes) {
      if (filter && !id.includes(filter)) continue;
      await tp(HUB[0], ham.topY + 0.05, HUB[1], 0); await frames(3);
      const r = await run(id, plan);
      verdict(r.ok, `on foot → ${id}`, JSON.stringify(r.st.p.map((v) => +v.toFixed(1))), r.st.island);
    }
  }

  // ------------------------------------------------------------------------------------------------ updraft → platform
  const T = L.tower, top = T.base[1] + T.height;
  if (parts.includes('tower')) {
    const u = L.updrafts.find((x) => x.id === 'u_guet');
    await tp(-2, 50.05, -1, 0); await frames(3);
    const r = await run('updraft → platform', [
      `{ do: 'gotoUntil', name: 'enter updraft', x: ${u.base[0]}, z: ${u.base[2]}, until: (p) => p.inUpdraft, timeout: 25 }`,
      `{ do: 'wait', name: 'ride', until: (p) => p.position.y > ${top + 2.5}, timeout: 30 }`,
      `{ do: 'land', name: 'onto the platform', x: ${T.base[0]}, z: ${T.base[2]}, r: 4.5, until: (p) => p.grounded, timeout: 30 }`,
      `{ do: 'sleep', t: 0.5 }`,
    ], [{ name: 'updraft', when: (s) => s.st.inUpdraft && s.st.p[1] > 62 }]);
    const p = r.st.p;
    verdict(r.ok && Math.abs(p[1] - top) < 0.3 && Math.hypot(p[0] - T.base[0], p[2] - T.base[2]) < T.platformRadius, 'updraft u_guet → watchtower platform', JSON.stringify(p.map((v) => +v.toFixed(2))));
    await shot(`${tag}-platform`);
  }

  // ------------------------------------------------------------------------------------------------ platform → chapel
  if (parts.includes('chapel')) {
    const ch = isl('chapelle'), staff = Z.caches.find((c) => c.id === 'w_baton');
    const ux = ch.x - T.base[0], uz = ch.z - T.base[2], l = Math.hypot(ux, uz);
    const land = [staff.position[0], ch.z - 8.5];
    await tp(T.base[0], top + 0.05, T.base[2], Math.atan2(ux, uz)); await frames(5);
    const edge = [T.base[0] + (ux / l) * (T.platformRadius + 2), T.base[2] + (uz / l) * (T.platformRadius + 2)];
    const r = await run('platform → chapel', [
      `{ do: 'gotoUntil', name: 'run to the opening', x: ${edge[0]}, z: ${edge[1]}, until: (p) => !p.grounded || Math.hypot(p.position.x - ${T.base[0]}, p.position.z - ${T.base[2]}) > ${T.platformRadius - 0.6}, timeout: 10 }`,
      `{ do: 'jump', name: 'jump off', hold: 10 }`,
      `{ do: 'keepSleep', x: ${land[0]}, z: ${land[1]}, t: 0.5 }`,
      `{ do: 'ensureGlide', timeout: 5 }`,
      `{ do: 'land', name: 'glide to the chapel', x: ${land[0]}, z: ${land[1]}, r: 2, timeout: 40 }`,
      `{ do: 'sleep', t: 0.4 }`,
      go(staff.position[0], ch.z - 7.2, 'in front of the arch', 0.8),
      go(staff.position[0], staff.position[2], 'the staff on the altar', 0.7),
    ], [{ name: 'glide-chapel', when: (s) => s.st.gliding && Math.hypot(s.st.p[0] - ch.x, s.st.p[2] - ch.z) < 30 }]);
    verdict(r.ok && r.st.island === 'chapelle', 'glide platform → chapel → altar', JSON.stringify(r.st.p.map((v) => +v.toFixed(1))), r.st.island);
  }

  // ------------------------------------------------------------------------------------------------ beauty tour
  if (parts.includes('tour')) {
    const views = {
      hameau: '30,72,40,0,52,-4', tour: '8,62,8,-9,62,-16', cimetiere: '36,58,4,58,47,-17', potager: '-30,59,-10,-50,49,-28',
      chapelle: '-22,66,20,-36,57,40', panorama: '-60,95,70,0,50,-5',
    };
    await tp(L.spawn.position[0], L.spawn.position[1] + 0.05, L.spawn.position[2], L.spawn.yaw);
    for (const t of [1, 0.5, 0]) {
      await ev(`__game.setTimeOfDay(${t})`);
      const tt = String(t).replace('.', '');
      await ev(`__game.cam()`); await frames(10); await shot(`${tag}-chase-${tt}`);
      for (const [n, c] of Object.entries(views)) {
        await ev(`__game.cam(${c})`); await frames(8); await shot(`${tag}-${n}-${tt}`);
        const i = await info(); log('view', n, t, 'dc', i.drawCalls, 'tri', i.triangles);
      }
    }
    await ev(`__game.cam()`);
  }

  // ------------------------------------------------------------------------------------------------ budget
  // Whole frame (shadow pass and post included), so an upper bound of world + city. Use with q=low.
  if (parts.includes('budget')) {
    const worst = { drawCalls: 0, triangles: 0, at: '' };
    const note = async (name) => {
      const i = await info();
      if (i.triangles > worst.triangles) worst.at = name;
      worst.drawCalls = Math.max(worst.drawCalls, i.drawCalls); worst.triangles = Math.max(worst.triangles, i.triangles);
      log(name.padEnd(18), 'dc', i.drawCalls, 'tri', i.triangles);
    };
    const views = { wide: [95, 92, 105, 0, 52, -5], title: [60, 80, 40, -6, 66, -10], aboveHameau: [15, 95, 25, -2, 50, -4], fromChapel: [-40, 66, 50, 0, 50, -5] };
    const chase = { spawn: [...L.spawn.position, L.spawn.yaw], square: [6, 50, -2, 2.4], platform: [T.base[0], top, T.base[2], 2.6], cemetery: [48, 46, -10, 1.9], patch: [-42, 48, -22, -2.2], chapel: [-36, 56, 36, 3.14] };
    for (const t of [1, 0]) {
      await ev(`__game.setTimeOfDay(${t})`);
      for (const [n, v] of Object.entries(views)) { await ev(`__game.cam(${v.join(',')})`); await frames(4); await note(`${n}@${t}`); }
      await ev(`__game.cam()`);
      for (const [n, p] of Object.entries(chase)) { await tp(p[0], p[1] + 0.05, p[2], p[3]); await frames(6); await note(`${n}@${t} (chase)`); }
    }
    const i = await info();
    log('WORST', JSON.stringify(worst), 'tier', i.tier, 'backend', i.backend);
    log('breakdown', JSON.stringify(await ev(`__game.breakdown()`)));
  }
  log(`zombies-map: ${pass} pass, ${fail} fail`);
};
