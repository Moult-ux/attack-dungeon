// Treasure & shop checks (design: docs/design/boutique.md). Everything is read from `__game.ctx.level`.
//   1. placement — every chest on solid ground (or in free air for the balloons), not buried, not in a wall, away
//      from crystals, updrafts, respawn points, the shop rug and the other chests; loose coins in free air; the shop
//      rug flat, the shop cameras with a clear view of the fitting spot;
//   2. pickup    — every chest opens when the hero walks (or glides) into it, every loose coin is taken;
//   3. routes    — the intended ways to the hard chests, flown by a bot with the real controller (headless);
//   4. wallet    — buy / refuse / equip / preview / royal reward / shop clock / save across a page reload;
//   5. pictures  — with `shots=1`: one picture per chest and the two shop framings.
//   6. feel      — a chest opened by touch credits the purse at once, counts its coins in `inFlight`, and every coin
//      flies into the hero (`coin:landed` × n, `inFlight` back to 0); a loose coin does the same; reset mid-flight.
//   7. save      — SaveStore rules in the page (dev server only: imports src/game/economy/save.ts): garbage, newer
//      versions, numeric strings, late host answer (merge with this session's earnings), null, garbage, rejection,
//      a host that never answers or throws; then localStorage refused → « Rejouer » keeps the purse via window.name,
//      and localStorage + window.name both refused → the game still plays and pays.
//   node tools/shot.mjs --script tools/scenarios/treasure.mjs --out shots/<dir>/x.png [--params "shots=1&only=routes,feel,save"]
// Prints one line per check and ends with `treasure: all ok` or `treasure: N PROBLEM(S)`.
export default async ({ page, shot, ev, sleep, frames, info, log }) => {
  const q = new URL(page.url()).searchParams;
  const only = q.get('only');
  const want = (part) => !only || only.split(',').includes(part);
  let bad = 0;
  const check = (ok, ...msg) => { if (!ok) bad++; log(ok ? '  ok     ' : '  PROBLEM', ...msg); };
  await sleep(800);
  await ev(`__game.resetSave()`);

  // ------------------------------------------------------------------ 1. placement
  if (want('placement')) {
    log('--- placement');
    const rep = await ev(`(() => {
      const ctx = __game.ctx, L = ctx.level, T = ctx.player.position.constructor;
      const ray = (x, y, z, dx, dy, dz, max) => { const h = ctx.collision.raycast(new T(x, y, z), new T(dx, dy, dz), max); return h ? h.distance : null; };
      const ring = (x, y, z, max, from = 0) => { let m = Infinity; for (let a = 0; a < 8; a++) { const cx = Math.cos(a * Math.PI / 4), cz = Math.sin(a * Math.PI / 4); const d = ray(x + cx * from, y, z + cz * from, cx, 0, cz, max); if (d !== null) m = Math.min(m, d + from); } return m; };
      const near = (p, list, get) => { let m = Infinity, id = ''; for (const o of list) { const g = get(o); const d = Math.hypot(p[0] - g[0], p[1] - g[1], p[2] - g[2]); if (d < m) { m = d; id = o.id; } } return [+m.toFixed(1), id]; };
      const perch = (c) => L.perches.find((p) => Math.hypot(p.position[0] - c.position[0], p.position[2] - c.position[2]) < 0.5);
      const chests = L.chests.map((c) => {
        const [x, y, z] = c.position;
        // Ground chests have their own box collider (game/economy: four sides and a top, no bottom face): the probes
        // start inside it (ground), above it (ceiling) or just outside it (sides) so they measure the world around.
        const below = c.airborne ? ray(x, y + 1.2, z, 0, -1, 0, 12) : (() => { const d = ray(x, y + 0.3, z, 0, -1, 0, 12); return d === null ? null : d + 0.9; })();
        const upFrom = c.airborne ? 0.4 : 1.05;
        const upHit = ray(x, y + upFrom, z, 0, 1, 0, 6);
        const up = upHit === null ? null : upHit + upFrom - 0.4;
        const upDraft = L.updrafts.map((u) => Math.hypot(x - u.base[0], z - u.base[2]) - u.radius).filter((d, i) => y > L.updrafts[i].base[1] - 2 && y < L.updrafts[i].base[1] + L.updrafts[i].height + 2);
        return {
          id: c.id, tier: c.tier, air: c.airborne, perch: !!perch(c),
          ground: below === null ? null : +(below - 1.2).toFixed(2), ceiling: up === null ? null : +up.toFixed(1), side: +Math.min(99, ring(x, y + 0.45, z, 6, c.airborne ? 0 : 0.66)).toFixed(2),
          crystal: near(c.position, L.crystals, (o) => o.position), chest: near(c.position, L.chests.filter((o) => o !== c), (o) => o.position),
          respawn: near(c.position, [...L.islands, { id: 'spawn', respawn: L.spawn.position }], (o) => o.respawn),
          updraft: +Math.min(99, ...upDraft).toFixed(1), rug: +Math.hypot(x - L.shop.rug.position[0], z - L.shop.rug.position[2]).toFixed(1), killMargin: +(y - L.killY).toFixed(1),
        };
      });
      const coins = L.looseCoins.map((c) => {
        const [x, y, z] = c.position;
        const d = [[1,0,0],[-1,0,0],[0,0,1],[0,0,-1],[0,1,0],[0,-1,0]].map((v) => ray(x, y, z, v[0], v[1], v[2], 3)).filter((v) => v !== null);
        return { id: c.id, free: +Math.min(99, ...d).toFixed(2), crystal: near(c.position, L.crystals, (o) => o.position) };
      });
      const S = L.shop, r = S.rug.position;
      const rug = [[0,0],[1.8,0],[-1.8,0],[0,1.8],[0,-1.8]].map(([dx, dz]) => { const g = ray(r[0] + dx, r[1] + 1.5, r[2] + dz, 0, -1, 0, 4); return g === null ? null : +(g - 1.5).toFixed(2); });
      const sight = (cam) => { const a = cam.position, b = [S.fitting.position[0], S.fitting.position[1] + 1.4, S.fitting.position[2]]; const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const h = ray(a[0], a[1], a[2], (b[0] - a[0]) / d, (b[1] - a[1]) / d, (b[2] - a[2]) / d, d); return h === null ? 'clear' : +h.toFixed(1); };
      const camFree = (cam) => +Math.min(99, ring(cam.position[0], cam.position[1], cam.position[2], 4)).toFixed(2);
      return { chests, coins, rug, sight: [sight(S.camera), sight(S.camera.portrait)], camFree: [camFree(S.camera), camFree(S.camera.portrait)], rugCrystal: near(r, L.crystals, (o) => o.position), rugRespawn: near(r, L.islands, (o) => o.respawn) };
    })()`);
    for (const c of rep.chests) {
      // A chest on a perch stands on planks city/ builds on the needle: until they exist the rock is ≤ 0.25 m below.
      const okGround = c.air ? (c.ground === null || c.ground > 6) : (c.ground !== null && c.ground > -0.08 && c.ground < (c.perch ? 0.3 : 0.08));
      const okCeil = c.ceiling === null || c.ceiling > 1.6;
      const okSide = c.air ? c.side > 3 : c.side > 0.6;
      const okZones = c.crystal[0] >= 3 && c.chest[0] >= 4 && c.respawn[0] >= 3 && c.updraft >= 1.5 && c.rug >= 4.5 && c.killMargin > 6;
      check(okGround && okCeil && okSide && okZones, c.id.padEnd(16), c.tier.padEnd(5), c.air ? 'air   ' : c.perch ? 'perch ' : 'ground',
        'ground', c.ground, 'ceiling', c.ceiling, 'side', c.side, '| crystal', c.crystal.join(' '), 'chest', c.chest.join(' '), 'respawn', c.respawn.join(' '), 'updraft', c.updraft, 'rug', c.rug);
    }
    for (const c of rep.coins) check(c.free > 0.6 && c.crystal[0] >= 2.5, c.id.padEnd(16), 'free', c.free, 'crystal', c.crystal.join(' '));
    // The rug lies on a low round stone dais (city/echoppe.ts: 0.25 m, so the grass does not grow through it): the
    // centre may stand up to 0.3 m above the grass, the ring 1.8 m out is on the grass.
    check(rep.rug[0] !== null && rep.rug[0] > -0.32 && rep.rug[0] < 0.06 && rep.rug.slice(1).every((g) => g !== null && Math.abs(g) < 0.06), 'shop rug flat (on its dais)', JSON.stringify(rep.rug));
    check(rep.sight.every((s) => s === 'clear'), 'shop cameras see the fitting spot', JSON.stringify(rep.sight));
    check(rep.camFree.every((d) => d > 0.8), 'shop cameras in free space', JSON.stringify(rep.camFree));
    // A respawn next to the stall is welcome, but never inside the prompt zone (the shop must not offer itself after a fall).
    check(rep.rugCrystal[0] >= 4.5 && rep.rugRespawn[0] >= 3.4, 'shop rug clear of crystals / respawn', rep.rugCrystal.join(' '), rep.rugRespawn.join(' '));
  }

  // ------------------------------------------------------------------ 5. pictures (before anything is opened)
  if (q.get('shots') === '1') {
    const chests = await ev(`__game.ctx.level.chests.map((c) => ({ id: c.id, p: c.position, yaw: c.yaw, air: c.airborne }))`);
    for (const c of chests) {
      const d = c.air ? 12 : 7.5, h = c.air ? 4 : 3.6;
      await ev(`__game.cam(${c.p[0] + Math.sin(c.yaw) * d}, ${c.p[1] + h}, ${c.p[2] + Math.cos(c.yaw) * d}, ${c.p[0]}, ${c.p[1] + 0.5}, ${c.p[2]})`);
      await frames(3);
      await shot(`chest-${c.id}`);
    }
    await ev(`__game.gotoShop(); __game.shopCam('landscape')`);
    await frames(4);
    await shot('shop-camera');
    await ev(`__game.cam()`);
  }

  // ------------------------------------------------------------------ 2. pickup
  if (want('pickup')) {
    log('--- pickup');
    const ids = await ev(`__game.ctx.level.chests.map((c) => c.id)`);
    for (const id of ids) {
      await ev(`(() => {
        const c = __game.ctx.level.chests.find((k) => k.id === '${id}');
        const where = __game.gotoChest('${id}');
        if (where === 'top') return; // a needle: standing on it is touching it
        // Walk (or glide) toward it with the real controller; the pickup test runs on the next drawn frames.
        const P = __player;
        let opened = false;
        P.simulate(c.airborne ? 0.9 : 0.6, (t) => {
          const p = P.ctrl.pos, dx = c.position[0] - p.x, dz = c.position[2] - p.z, h = Math.hypot(dx, dz) || 1;
          const o = { x: dx / h, z: dz / h, held: false, pressed: false };
          if (c.airborne && !opened && !P.ctrl.gliding) { o.pressed = true; opened = true; }
          return o;
        });
      })()`);
      await frames(3);
      const w = await ev(`({ opened: __game.economy.opened.has('${id}'), coins: __game.economy.coins })`);
      check(w.opened, 'touch opens', id, '→ purse', w.coins);
    }
    const expected = await ev(`__game.ctx.level.chests.reduce((s, c) => s + ({ bois: 10, dore: 25, royal: 50 })[c.tier], 0)`);
    // (a loose coin hanging right above a chest may have been taken on the way: it is worth 1)
    const purse = await ev(`__game.economy.coins - __game.economy.taken.size`);
    check(purse === expected, 'purse after every chest', purse, '=', expected);
    // loose coins: stand on each one
    const coins = await ev(`__game.ctx.level.looseCoins.map((c) => c.id)`);
    for (const id of coins) {
      await ev(`(() => { const c = __game.ctx.level.looseCoins.find((k) => k.id === '${id}'); __game.teleport(c.position[0], c.position[1] - 0.9, c.position[2]); })()`);
      await frames(2);
    }
    const taken = await ev(`__game.economy.taken.size`);
    check(taken === coins.length, 'loose coins taken', taken, '/', coins.length);
    await ev(`__game.resetSave()`);
  }

  // ------------------------------------------------------------------ 3. routes (headless bot, real controller)
  if (want('routes')) {
    log('--- routes');
    const res = await ev(`(() => {
      const P = __player, c = P.ctrl, T = c.pos.constructor, L = __game.ctx.level;
      const chest = (id) => L.chests.find((k) => k.id === id);
      /**
       * start: feet position · way: [[x, z, tolerance]…] flown at full stick · goal: chest id.
       * o.jump = seconds before the first jump · o.riseTo = wait in an updraft until this altitude · o.through = the
       * chest hangs in the air (fly through it) · otherwise the bot hovers above the chest, folds the wing and drops on it.
       * Returns the closest approach of the hero's chest (feet + 0.9) to the chest's centre (base + 0.5).
       */
      function fly(name, start, way, goal, o = {}) {
        const k = chest(goal), target = k.position;
        c.teleport(new T(...start), 0);
        let best = 1e9, bestAt = null, leg = 0, lastPress = -9, jumped = o.jump === undefined, launched = !o.riseTo, t0 = 0, dropping = false;
        P.simulate(o.seconds ?? 45, (t) => {
          const p = c.pos;
          const d = Math.hypot(p.x - target[0], p.y + 0.9 - target[1] - 0.5, p.z - target[2]);
          if (d < best) { best = d; bestAt = [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1), c.grounded ? 'ground' : c.gliding ? 'glide' : 'fall', +t.toFixed(1) + 's']; }
          if (best < k.radius * 0.9) return {};
          if (!launched) { if (p.y >= o.riseTo) { launched = true; t0 = t; } return {}; }
          const out = { x: 0, z: 0, held: false, pressed: false };
          let tx, tz, mag = 1;
          if (leg < way.length) { tx = way[leg][0]; tz = way[leg][1]; if (Math.hypot(tx - p.x, tz - p.z) < (way[leg][2] ?? 1)) leg++; }
          if (leg >= way.length) {
            tx = target[0]; tz = target[2];
            const h = Math.hypot(tx - p.x, tz - p.z);
            if (!o.through) {
              if (dropping || c.grounded) mag = Math.min(1, h / 1.5);
              else if (h < 6) mag = Math.min(1, Math.max(0.1, h / 6));
              // right above it and still high: fold the wing and drop
              if (!dropping && c.gliding && h < 0.9 && p.y > target[1] + 1.2 && t - lastPress > 0.4) { out.pressed = true; lastPress = t; dropping = true; }
            }
          }
          const dx = tx - p.x, dz = tz - p.z, h = Math.hypot(dx, dz) || 1;
          out.x = dx / h * mag; out.z = dz / h * mag;
          if (!jumped && c.grounded && t - t0 > o.jump) { out.pressed = true; out.held = true; jumped = true; lastPress = t; return out; }
          if (o.jump !== undefined && jumped && t - lastPress < 0.4 && !dropping) out.held = true;
          if (!dropping && !c.grounded && !c.gliding && c.vel.y < 0.5 && t - lastPress > 0.4 && p.y > target[1] + 1.0) { out.pressed = true; lastPress = t; }
          return out;
        });
        return { name, goal, radius: k.radius, best: +best.toFixed(2), bestAt };
      }
      // The four openings of the belfry top (the parapet blocks sit on the diagonals).
      const top = [-8, 90.05, -8];
      const E = [[-3.2, -8, 0.9], [1.5, -7.5, 1.5]], W = [[-12.8, -8, 0.9], [-17, -8, 1.5]], N = [[-8, -3.2, 0.9], [-7.5, 1.5, 1.5]], S = [[-8, -12.8, 0.9], [-8.3, -17, 1.5]];
      const uMage = [21, 36.05, 66], uGarden = [-17.4, 40.05, -65], uTower = [0.6, 60.05, -8];
      return [
        fly('Beffroi (est) → toit de la taverne', top, E, 'k_toit_taverne'),
        fly('courant du Beffroi → toit de la taverne', uTower, [], 'k_toit_taverne', { riseTo: 80 }),
        fly('Beffroi (est) → grand toit rouge', top, E, 'k_toit_rouge'),
        fly('Beffroi (ouest) → chapeau du moulin', top, W, 'k_chapeau'),
        fly('terrasse du départ → Grand Plongeon', [12.5, 60.05, 18.5], [[16.5, 22.5, 1.2]], 'k_plongeon', { jump: 0.2, seconds: 60 }),
        fly('la Vigie → Grand Plongeon', [46, 68.05, 40], [], 'k_plongeon', { seconds: 60 }),
        fly('pont du Marché, par-dessus la corde → sous le pont', [44.2, 53.6, -13.9], [], 'k_pont', { jump: 0.3 }),
        fly('Pierre 3, saut plané → cerisier', [-17.6, 50.55, -49.8], [], 'k_cerisier', { jump: 0.3 }),
        fly('courant des Jardins → cerisier', uGarden, [], 'k_cerisier', { riseTo: 60 }),
        fly('courant du Mage → tour brisée', uMage, [], 'k_tour', { riseTo: 60 }),
        fly('courant du Mage → nid de la Vigie', uMage, [], 'k_vigie', { riseTo: 93 }),
        fly('Beffroi (nord) → nid de la Vigie', top, N, 'k_vigie'),
        fly('Beffroi (nord) → ballon de l’Est', top, N, 'k_ballon_est', { through: true, seconds: 14 }),
        fly('Beffroi (sud) → ballon du Sud', top, S, 'k_ballon_sud', { through: true, seconds: 14 }),
        fly('courant du Mage → ballon du retour', uMage, [], 'k_ballon_retour', { riseTo: 93.1, through: true, seconds: 30 }),
      ];
    })()`);
    for (const r of res) check(r.best < r.radius, r.name.padEnd(46), 'closest', r.best, '(radius', r.radius + ')', JSON.stringify(r.bestAt));
    await ev(`__game.teleport(...__game.ctx.level.spawn.position)`);
    await frames(2);
    await ev(`__game.resetSave()`);
  }

  // ------------------------------------------------------------------ 4. wallet, shop state, save
  if (want('wallet')) {
    log('--- wallet');
    const w = () => ev(`__game.wallet()`);
    // Leave whatever chest or coin the previous part ended on: resetSave() closes this run's chests again.
    await ev(`(() => { const s = __game.ctx.level.spawn.position; __game.teleport(s[0], s[1] + 0.5, s[2]); })()`);
    await frames(6);
    await ev(`__game.resetSave(); __game.giveCoins(100)`);
    let r = await ev(`__game.buy('sillage:or')`);
    let s = await w();
    check(r.ok && s.coins === 80 && s.sillage === 'or' && s.look.sillage === 'or', 'buy sillage:or → 80 left, worn at once', JSON.stringify(r));
    r = await ev(`__game.buy('sillage:or')`);
    check(!r.ok && r.reason === 'owned', 'buying it twice is refused', JSON.stringify(r));
    r = await ev(`__game.buy('voile:royale')`);
    check(!r.ok && r.reason === 'not-for-sale', 'chest exclusives are not for sale', JSON.stringify(r));
    r = await ev(`__game.buy('pouvoir:double-saut')`);
    check(!r.ok && r.reason === 'coins' && r.missing === 60, 'too expensive → missing 60', JSON.stringify(r));
    r = await ev(`__game.buy('pouvoir:bottes')`);
    s = await w();
    check(r.ok && s.coins === 20 && s.powers.includes('bottes') && Math.abs(s.mods.runSpeed - 1.15) < 1e-6, 'buy bottes → runSpeed ×1.15', JSON.stringify(s.mods));
    await ev(`__game.setPower('bottes', false)`);
    s = await w();
    check(!s.powers.includes('bottes') && s.mods.runSpeed === 1, 'power switched off → neutral', JSON.stringify(s.mods));
    await ev(`__game.setPower('bottes', true)`);
    r = await ev(`__game.buy('fete:feu')`);
    r = await ev(`__game.buy('fete:feu')`);
    s = await w();
    check(r.ok && s.coins === 0 && !s.owned.includes('fete:feu'), 'fireworks are bought again and again', s.coins);
    await frames(40);
    await ev(`__game.preview('voile:dragon')`);
    s = await w();
    check(s.look.voile === 'dragon' && s.voile === 'cite', 'trying on a voile changes the look only', JSON.stringify(s.look));
    // shop screen: opens only when allowed, stops the clock, drops the preview on close
    await ev(`__game.gotoShop()`);
    await frames(6);
    check((await info()).shopNear === true, 'standing on the rug → shop:near');
    const t0 = await ev(`(__game.shop(true), __game.ctx.game.runTime)`);
    await frames(12);
    const t1 = await ev(`__game.ctx.game.runTime`);
    check((await info()).shopOpen && t1 === t0, 'shop open → run clock stopped', t0.toFixed(2), t1.toFixed(2));
    if (q.get('shots') === '1') { await ev(`__game.shopCam('landscape')`); await frames(3); await shot('shop-open'); await ev(`__game.shopCam()`); }
    await ev(`__game.shop(false)`);
    await frames(4);
    s = await w();
    const t2 = await ev(`__game.ctx.game.runTime`);
    check(!s.shop.open && s.look.voile === 'cite' && t2 > t1, 'shop closed → preview dropped, clock runs', JSON.stringify(s.look));
    // royal chest: coins + exclusive item, worn at once
    await ev(`__game.openChest('k_plongeon')`);
    s = await w();
    check(s.coins === 50 && s.owned.includes('voile:royale') && s.voile === 'royale' && s.found.includes('k_plongeon'), 'royal chest → 50 pièces + Voile Royale worn', s.voile);
    // save: flush, reload the page, everything but the run is back
    await ev(`__game.economy.save.flush()`);
    const layers = s.save;
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180_000 });
    await ev(`__game.start()`);
    s = await w();
    check(s.coins === 50 && s.voile === 'royale' && s.sillage === 'or' && s.powers.includes('bottes') && s.found.includes('k_plongeon') && s.opened.length === 0,
      '« Rejouer » (reload) keeps purse, items, loadout, Carnet; chests are full again', JSON.stringify({ layers, coins: s.coins, voile: s.voile, opened: s.opened.length }));
    // finale prize
    await ev(`__gameplay.collectAll()`);
    s = await w();
    const prize = await ev(`__game.ctx.level.finalePrize`);
    check(s.coins === 50 + prize, 'last crystal pays the finale prize', s.coins);
    await ev(`__game.resetSave()`);
  }

  // ------------------------------------------------------------------ 6. feel: purse, inFlight, flying coins
  if (want('feel')) {
    log('--- feel');
    await ev(`__game.resetSave(); window.__landed = 0; window.__landedLeft = []; __game.ctx.events.on('coin:landed', (e) => { window.__landed += e.n; window.__landedLeft.push(e.left); })`);
    await ev(`(() => { const c = __game.ctx.level.chests.find((k) => k.id === 'k_bienvenue'); __game.teleport(c.position[0] + 4, c.position[1] + 0.05, c.position[2]); })()`);
    await frames(3);
    // walk in: the touch credits at once and counts the coins as flying
    await ev(`(() => { const c = __game.ctx.level.chests.find((k) => k.id === 'k_bienvenue'); __game.teleport(c.position[0] + 1.1, c.position[1] + 0.05, c.position[2]); })()`);
    await frames(2);
    let w = await ev(`__game.wallet()`);
    check(w.coins === 10 && w.inFlight > 0 && w.inFlight <= 10, 'touch: purse credited at once, coins in flight', JSON.stringify({ coins: w.coins, inFlight: w.inFlight }));
    // walk away while they fly: they follow the hero
    await ev(`(() => { const c = __game.ctx.level.chests.find((k) => k.id === 'k_bienvenue'); __game.teleport(c.position[0] + 7, c.position[1] + 0.05, c.position[2] + 3); })()`);
    let landed = 0;
    for (let i = 0; i < 40 && landed < 10; i++) { await frames(5); landed = await ev(`window.__landed`); }
    w = await ev(`__game.wallet()`);
    const lefts = await ev(`window.__landedLeft`);
    check(landed === 10 && w.inFlight === 0 && lefts[lefts.length - 1] === 0, 'every coin reached the hero (coin:landed × 10, inFlight 0)', landed, JSON.stringify(lefts));
    const anim = await ev(`(() => { const m = __game.ctx.scene.getObjectByName('treasure-chests'); return !!m && m.visible; })()`);
    check(anim, 'chest mesh in the scene');
    // a loose coin: +1 at once, flies, lands
    await ev(`window.__landed = 0; (() => { const c = __game.ctx.level.looseCoins.find((k) => k.trail === 't_pierres'); __game.teleport(c.position[0], c.position[1] - 0.9, c.position[2]); })()`);
    await frames(2);
    w = await ev(`__game.wallet()`);
    // (the hero falls from there and may take the next coins of the string: each one is worth 1)
    check(w.taken >= 1 && w.coins === 10 + w.taken, 'loose coin: +1 at once', w.coins, 'taken', w.taken);
    for (let i = 0; i < 20 && (await ev(`__game.economy.inFlight`)) > 0; i++) await frames(4);
    w = await ev(`__game.wallet()`);
    check((await ev(`window.__landed`)) === w.taken && w.inFlight === 0, 'loose coins flew into the hero', JSON.stringify({ landed: await ev(`window.__landed`), inFlight: w.inFlight }));
    // a reset while coins fly leaves nothing owed
    await ev(`(() => { const c = __game.ctx.level.chests.find((k) => k.id === 'k_taverne'); __game.gotoChest('k_taverne'); })()`);
    await ev(`(() => { const c = __game.ctx.level.chests.find((k) => k.id === 'k_taverne'); __game.teleport(c.position[0], c.position[1] + 0.05, c.position[2] + 1.0); })()`);
    await frames(3);
    await ev(`(() => { const s = __game.ctx.level.spawn.position; __game.teleport(s[0], s[1] + 0.05, s[2]); __game.resetSave(); })()`);
    await frames(40);
    w = await ev(`__game.wallet()`);
    check(w.coins === 0 && w.inFlight === 0 && w.opened.length === 0, 'reset mid-fountain: purse 0, nothing in flight, chests closed', JSON.stringify({ coins: w.coins, inFlight: w.inFlight }));
    await ev(`(() => { const s = __game.ctx.level.spawn.position; __game.teleport(s[0], s[1] + 0.05, s[2]); })()`);
    await frames(3);
    await ev(`__game.resetSave()`);
  }

  // ------------------------------------------------------------------ 7. save: SaveStore rules, refused storage
  if (want('save')) {
    log('--- save');
    // dev server only (no failing request on a production build): Vite's client script is in the page
    const dev = await ev(`!!document.querySelector('script[src="/@vite/client"]')`);
    if (!dev) log('  (production build: SaveStore unit checks skipped, storage checks below still run)');
    else {
      const r = await ev(`(async () => {
        const S = await import('/src/game/economy/save.ts');
        const out = {};
        out.garbage = [null, 3, 'x', [], {}, { v: 'one' }, { v: 0 }].every((g) => S.sanitizeSave(g) === null);
        out.future = S.sanitizeSave({ v: 2, earned: 999 }) === null && S.isFromTheFuture({ v: 2 });
        const t = S.sanitizeSave({ v: 1, earned: '120', spent: 500, owned: ['sillage:or', 7, 'x'.repeat(200)], equipped: { voile: 'dragon' }, found: ['k_pont', 'k_pont'] });
        out.tolerant = t && t.earned === 120 && t.spent === 120 && t.owned.length === 1 && t.equipped.sillage === 'turquoise' && t.found.length === 1;
        // late merge: boot had 100/40, this session earned 30 and spent 20 and wore nothing new; the host knew 150/60
        const boot = { v: 1, earned: 100, spent: 40, owned: ['sillage:or'], equipped: { voile: 'cite', sillage: 'or' }, powersOff: [], found: ['k_pont'] };
        const mine = { ...boot, earned: 130, spent: 60, owned: ['sillage:or', 'voile:marche'], found: ['k_pont', 'k_taverne'] };
        const theirs = { v: 1, earned: 150, spent: 60, owned: ['pouvoir:bottes'], equipped: { voile: 'nuage', sillage: 'turquoise' }, powersOff: ['bottes'], found: ['k_mage'] };
        const m = S.mergeLate(boot, mine, theirs);
        out.merge = m.earned === 180 && m.spent === 80 && m.owned.length === 3 && m.found.length === 3 && m.equipped.voile === 'nuage' && m.powersOff[0] === 'bottes';
        const mine2 = { ...mine, equipped: { voile: 'marche', sillage: 'or' } };
        out.mergeKeepsWorn = S.mergeLate(boot, mine2, theirs).equipped.voile === 'marche';
        // stores with misbehaving host adapters (each store reads/writes the same storage as the game: restore after)
        const saved = (() => { try { return localStorage.getItem('cite-perchee:sauvegarde'); } catch { return null; } })();
        const savedName = window.name;
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        const stores = [];
        const make = (adapter) => { const st = S.createSaveStore(); stores.push(st); const seen = []; st.subscribe((d) => seen.push(d)); st.attach(adapter); return { st, seen }; };
        const writes = [];
        const late = make({ load: () => wait(150).then(() => ({ v: 1, earned: 500, spent: 0, owned: ['voile:dragon'], equipped: { voile: 'dragon', sillage: 'turquoise' }, powersOff: [], found: [] })), save: async (d) => { writes.push(d); } });
        const before = late.st.get();
        late.st.set({ ...before, earned: before.earned + 25 }, true);
        const pendingLayer = late.st.layers.remote;
        await wait(300);
        out.late = pendingLayer === 'pending' && late.st.layers.remote === 'ready' && late.seen.length === 1 && late.st.get().earned === Math.max(before.earned, 500) + 25 && late.st.get().owned.includes('voile:dragon') && writes.length >= 1;
        const nul = make({ load: async () => null, save: async () => {} }); await wait(20);
        out.null = nul.st.layers.remote === 'ready' && nul.seen.length === 0;
        const junk = make({ load: async () => ({ hello: 'world' }), save: async () => {} }); await wait(20);
        out.junk = junk.st.layers.remote === 'ready' && junk.seen.length === 0;
        const rej = make({ load: () => Promise.reject(new Error('no')), save: async () => { throw new Error('no'); } }); await wait(20);
        out.reject = rej.st.layers.remote === 'failed' && rej.seen.length === 0;
        const never = make({ load: () => new Promise(() => {}), save: async () => { writes.push('never'); } }); never.st.flush(); await wait(20);
        out.never = never.st.layers.remote === 'pending' && !writes.includes('never');
        const thrower = make({ load: () => { throw new Error('sync'); }, save: () => { throw new Error('sync'); } }); thrower.st.flush();
        out.throws = thrower.st.layers.remote === 'failed';
        const futureHost = make({ load: async () => ({ v: 9, earned: 1 }), save: async () => { writes.push('future'); } }); futureHost.st.flush(); await wait(20);
        out.futureHost = futureHost.st.layers.remote === 'failed' && !writes.includes('future');
        // these test stores also listen to pagehide: silence them, or they would write on the next reload
        for (const st of stores) { st.set = () => {}; st.flush = () => {}; }
        try { if (saved === null) localStorage.removeItem('cite-perchee:sauvegarde'); else localStorage.setItem('cite-perchee:sauvegarde', saved); } catch {}
        window.name = savedName;
        return out;
      })()`);
      for (const [k, v] of Object.entries(r)) check(v === true, 'SaveStore:', k);
    }
    // a newer build's document in localStorage is never overwritten
    // (this page must not write on its way out: its store is muted first)
    await ev(`(() => { const st = __game.economy.save; st.flush(); st.set = () => {}; st.flush = () => {}; try { localStorage.setItem('cite-perchee:sauvegarde', JSON.stringify({ v: 7, earned: 4242 })); } catch {} })()`);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180_000 });
    await ev(`__game.start()`);
    await frames(3);
    await ev(`__game.giveCoins(5); __game.economy.save.flush()`);
    const kept = await ev(`(() => { try { return JSON.parse(localStorage.getItem('cite-perchee:sauvegarde')).earned; } catch { return null; } })()`);
    check(kept === 4242, 'a v7 save in localStorage is left alone', kept);
    await ev(`__game.resetSave()`);
    // localStorage refused: « Rejouer » (a reload) keeps the purse through window.name
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('treasure-test')) return;
      const boom = () => { throw new DOMException('denied', 'SecurityError'); };
      try { Object.defineProperty(window, 'localStorage', { get: boom, configurable: true }); } catch {}
      if (sessionStorage.getItem('treasure-test') === 'both') {
        try { Object.defineProperty(window, 'name', { get: boom, set: boom, configurable: true }); } catch {}
      }
    });
    await ev(`sessionStorage.setItem('treasure-test', 'local'); window.name = ''`);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180_000 });
    await ev(`__game.start()`);
    await frames(3);
    let s = await ev(`__game.wallet()`);
    const refused = s.save.local === false;
    await ev(`__game.giveCoins(42); __game.buy('sillage:or'); __game.economy.save.flush()`);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180_000 });
    await ev(`__game.start()`);
    await frames(3);
    s = await ev(`__game.wallet()`);
    check(refused && s.coins === 22 && s.sillage === 'or' && s.save.session === true, 'localStorage refused → the purse survives « Rejouer » via window.name', JSON.stringify({ refused, coins: s.coins, sillage: s.sillage, layers: s.save }));
    // both refused: nothing persists, the game plays and pays
    await ev(`sessionStorage.setItem('treasure-test', 'both')`);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180_000 });
    await ev(`__game.start()`);
    await frames(3);
    await ev(`__game.openChest('k_bienvenue'); __game.giveCoins(30); __game.buy('pouvoir:boussole'); __game.economy.save.flush()`);
    await frames(20);
    s = await ev(`__game.wallet()`);
    check(s.coins === 10 && s.powers.includes('boussole') && s.save.local === false && s.save.session === false, 'localStorage and window.name refused → still earns, buys, wears', JSON.stringify({ coins: s.coins, layers: s.save }));
    await ev(`sessionStorage.removeItem('treasure-test')`);
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180_000 });
    await ev(`__game.start()`);
    await ev(`__game.resetSave(); window.name = ''`);
  }

  log(bad ? `treasure: ${bad} PROBLEM(S)` : 'treasure: all ok');
};
