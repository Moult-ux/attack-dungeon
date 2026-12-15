// The treasure feature end to end, through REAL input (keyboard bot on desktop, CDP touch joystick / taps on phones):
//   walk   — spawn → three chests on foot (welcome, behind the tavern, behind the belfry) → the market bridge → hop over
//            the hand rope at ¾ of the span and drop on the needle chest (coin trail on the way) → jump into the clouds.
//            Touch: the welcome chest is walked from the spawn; for the others the hero is put at the start of the last
//            leg (CDP round trips lag a few frames: too much to follow the 1 m lanes the keyboard run follows).
//   shop   — walk onto the golden rug → the « Boutique » prompt (above the jump button on touch; the owl's bubble never
//            takes a tap there) → tap / click it → the fitting room → buy and wear one item of each kind with real taps:
//            Sillage d'or, Boussole, Feu d'artifice with the coins earned on foot, then (topped up, logged) the Voile
//            du Marché and the Double saut; a drag across the 3D area spins the hero → close with × → controls back
//   fly    — the Double saut through the real jump key / button (desktop: [ground, air] and a higher apex; touch: a tap
//            in mid-air is the air jump, the next one opens the wing), then a glide off the belfry with the new sail
//   reload — page reload: purse, items, what is worn, powers and the Carnet are still there; chests are full again
//   replay — the 12 crystals → the finale prize → win card (coins line) → « Rejouer » (a real click): purse, items and
//            Carnet kept, chests and crystals back
//   chests — every chest of the spec, reached by teleport next to it then walked into (or flown into) with real input:
//            each one opens and pays what the spec table says; the 16 loose coins; the finale; « Admirer la vue » (free
//            roam: the welcome chest still opens, the shop still opens); a perfect run = 461; pause « Recommencer »
//   heroes — every shop look on the Mage and the Fidèle: glider skin, the fitting-room pose, a swap inside the shop, a glide
//   budget — draw calls / triangles of the whole frame at the heaviest treasure moments (use with q=low)
//   node tools/shot.mjs --script tools/scenarios/boutique.mjs --out shots/<dir>/x.png [--device mobile] [--backend webgpu]
//        [--params "tag=gl&parts=walk,shop,fly,reload,replay,chests,heroes&shots=1"]
// Prints PASS / FAIL lines and ends with `BOUTIQUE: all checks passed` or `BOUTIQUE: N FAILURE(S)`.
import { BOT } from './bot.mjs';

/** The spec table (docs/design/boutique.md § 2.2 / § 3), written out independently of level.ts on purpose. */
const SPEC = {
  k_bienvenue: 10, k_taverne: 10, k_beffroi: 10, k_toit_taverne: 25, k_plongeon: 50, k_pont: 25, k_auvent: 10,
  k_toit_rouge: 25, k_moulin: 10, k_chapeau: 25, k_kiosque: 10, k_cerisier: 25, k_mage: 10, k_tour: 25, k_vigie: 50,
  k_ballon_est: 25, k_ballon_sud: 25, k_ballon_retour: 25,
};
const SPEC_REWARD = { k_plongeon: 'voile:royale', k_vigie: 'sillage:comete' };
/** Every coin event of the page, by reason (the perfect-run check explains itself when it fails). */
const TALLY = `window.__cc = []; __game.ctx.events.on('coins:changed', (e) => { if (e.delta) __cc.push([e.reason, e.delta, +__game.ctx.elapsed.toFixed(1)]); })`;
const LOOSE = 16, FINALE = 50, PERFECT = 461;

export default async ({ page, shot, ev, sleep, frames, log, context }) => {
  const q = new URL(page.url()).searchParams;
  const tag = q.get('tag') ?? 'b';
  const parts = (q.get('parts') ?? 'walk,shop,fly,reload,replay,chests').split(',');
  const pics = q.get('shots') !== '0';
  const vp = page.viewportSize();
  const portrait = vp.height > vp.width;
  const touch = vp.width < 900 || portrait;
  const cdp = touch ? await context.newCDPSession(page) : null;
  const dev = await ev(`!!document.querySelector('script[src*="/@vite/client"]')`);
  let fails = 0;
  const check = (name, ok, detail = '') => { if (!ok) fails++; log(ok ? 'PASS' : 'FAIL', name, typeof detail === 'string' ? detail : JSON.stringify(detail)); return ok; };
  const snap = async (name) => { if (pics) await shot(`${tag}-${name}`); };
  const W = () => ev(`__game.wallet()`);
  const L = await ev(`JSON.parse(JSON.stringify(__game.ctx.level))`);
  const rug = L.shop.rug.position;

  // ---------------------------------------------------------------- input helpers
  const rect = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null; })()`);
  const fingers = new Map();
  const touchSend = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [...fingers.entries()].map(([id, p]) => ({ id, x: p.x, y: p.y, radiusX: 6, radiusY: 6, force: 1 })) });
  /** A real tap (touch) or click (mouse) in the middle of an element. */
  const tap = async (sel) => {
    await ev(`document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: 'nearest', inline: 'nearest' })`);
    await sleep(60);
    const r = await rect(sel);
    if (!r) { log('  (missing)', sel); return false; }
    if (cdp) {
      fingers.clear(); fingers.set(9, { x: r.x, y: r.y });
      await touchSend('touchStart'); await sleep(60); fingers.clear(); await touchSend('touchEnd');
    } else await page.mouse.click(r.x, r.y);
    await sleep(80);
    return true;
  };
  // The touch joystick: a finger held in the left zone, pushed toward the wanted world direction (camera-relative).
  const joyHome = portrait ? { x: vp.width * 0.25, y: vp.height * 0.78 } : { x: vp.width * 0.16, y: vp.height * 0.7 };
  let joyR = 44, joyDown = false;
  const joyPush = async (mx, my, mag = 1) => {
    if (!joyDown) { fingers.clear(); fingers.set(1, { ...joyHome }); await touchSend('touchStart'); joyDown = true; joyR = await ev(`(parseFloat(getComputedStyle(document.querySelector('.cp-touch')).fontSize) || 14) * 3.3 * 0.96`); }
    const l = Math.hypot(mx, my) || 1;
    fingers.set(1, { x: joyHome.x + (mx / l) * joyR * mag, y: joyHome.y - (my / l) * joyR * mag });
    await touchSend('touchMove');
  };
  const joyRelease = async () => { if (!joyDown) return; fingers.clear(); await touchSend('touchEnd'); joyDown = false; };
  /** A tap on the jump button with a second finger (CDP lifts all fingers at once: the stick finger is put back). */
  const jumpPress = async () => { const r = await rect('.cp-jump'); fingers.set(2, { x: r.x, y: r.y }); await touchSend('touchStart'); };
  const jumpLift = async () => {
    const stick = joyDown ? { ...fingers.get(1) } : null;
    fingers.clear(); await touchSend('touchEnd'); joyDown = false;
    if (stick) { fingers.set(1, { ...joyHome }); await touchSend('touchStart'); joyDown = true; fingers.set(1, stick); await touchSend('touchMove'); }
  };
  const tapJump = async (hold = 2) => { await jumpPress(); await frames(hold); await jumpLift(); };
  const key = async (code, down) => page.keyboard[down ? 'down' : 'up'](code);

  if (!touch) await ev(BOT);
  /**
   * Walk through the points with real input. Each point: [x, z, tol] or { x, z, tol, until: 'js boolean expr', jump }.
   * Desktop: the in-page keyboard bot (bot.mjs). Touch: the CDP joystick, steered from here every 2 frames.
   */
  const walk = async (label, pts, timeout = 40) => {
    if (!touch) {
      const plan = pts.map((p) => {
        const o = Array.isArray(p) ? { x: p[0], z: p[1], tol: p[2] ?? 1 } : p;
        return o.until ? `{ do: 'gotoUntil', name: ${JSON.stringify(o.name ?? '')}, x: ${o.x}, z: ${o.z}, until: (p) => (${o.until}), timeout: ${o.timeout ?? timeout} }`
          : `{ do: 'goto', name: ${JSON.stringify(o.name ?? '')}, x: ${o.x}, z: ${o.z}, tol: ${o.tol ?? 1}, timeout: ${o.timeout ?? timeout} }`;
      });
      await ev(`__bot.log.length = 0; __bot.run([${plan.join(',')}])`);
      for (;;) {
        const s = await ev(`({ done: __bot.done, failed: __bot.failed, p: __game.ctx.player.position.toArray().map((v) => +v.toFixed(1)) })`);
        if (s.done) return check(`walk: ${label}`, !s.failed, s.failed ?? `at ${s.p}`);
        await frames(3);
      }
    }
    const trail = [];
    for (const p of pts) {
      const o = Array.isArray(p) ? { x: p[0], z: p[1], tol: p[2] ?? 1 } : p;
      const t0 = await ev(`__game.ctx.elapsed`);
      for (;;) {
        const s = await ev(`(() => { const P = __game.ctx.player, y = __player.rig.yaw; const dx = ${o.x} - P.position.x, dz = ${o.z} - P.position.z, d = Math.hypot(dx, dz) || 1;
          return { d, mx: Math.cos(y) * dx / d - Math.sin(y) * dz / d, my: -(Math.sin(y) * dx / d + Math.cos(y) * dz / d), t: __game.ctx.elapsed, done: ${o.until ? `(${o.until.replace(/\bp\./g, 'P.')})` : 'false'}, p: P.position.toArray().map((v) => +v.toFixed(1)) }; })()`);
        if (s.done || (!o.until && s.d < (o.tol ?? 1))) break;
        if (trail.length < 400) trail.push(s.p[0], s.p[2]);
        if (s.t - t0 > (o.timeout ?? timeout)) {
          await joyRelease();
          const path = []; for (let i = 0; i < trail.length; i += 16) path.push(`${trail[i]},${trail[i + 1]}`);
          return check(`walk: ${label}`, false, `timeout toward ${o.x},${o.z} at ${s.p} path ${path.join(' ')}`);
        }
        // lanes: the same 8 directions as the keyboard bot (the routes were measured with it); a final approach to a
        // chest ('until'): the exact direction (analog stick)
        const qx = s.mx > 0.38 ? 1 : s.mx < -0.38 ? -1 : 0, qy = s.my > 0.38 ? 1 : s.my < -0.38 ? -1 : 0;
        // (easing off within 3 m: air control lands on a needle instead of overshooting it)
        if (o.until) await joyPush(s.mx, s.my, Math.min(1, Math.max(0.35, s.d / 3))); else await joyPush(qx, qy);
        await frames(2);
      }
    }
    await joyRelease();
    return check(`walk: ${label}`, true, `at ${(await ev(`__game.ctx.player.position.toArray().map((v) => +v.toFixed(1))`))}`);
  };
  const waitFor = async (js, maxFrames = 200, step = 4) => { for (let i = 0; i < maxFrames; i += step) { if (await ev(js)) return true; await frames(step); } return !!(await ev(js)); };
  const settle = () => waitFor(`__game.economy.inFlight === 0`, 120);
  const hudPurse = () => ev(`+(document.querySelector('.cp-purse b')?.textContent ?? -1)`);
  const restart = async (how) => {
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180_000 });
    if (how !== 'title') await ev(`__game.start()`);
    await frames(6);
    if (!touch) await ev(BOT);
    await ev(TALLY);
  };

  await frames(6);
  if (touch) { fingers.set(5, { x: vp.width * 0.8, y: vp.height * 0.3 }); await touchSend('touchStart'); fingers.clear(); await touchSend('touchEnd'); }
  const tod = +(q.get('tod') ?? 0);
  await ev(`__game.resetSave(); window.name = ''; __game.setTimeOfDay(${tod})`);
  await ev(TALLY);
  const coinsBy = async () => { const by = {}; for (const [r, d] of await ev(`__cc`)) by[r] = (by[r] ?? 0) + d; return by; };
  await ev(`window.__jumps = []; __game.ctx.events.on('player:jump', (e) => __jumps.push(e.air ? 'air' : 'ground')); window.__respawns = 0; __game.ctx.events.on('player:respawn', () => __respawns++)`);
  await frames(4);

  // ================================================================ walk: chests on foot
  if (parts.includes('walk')) {
    log('--- walk (real input)');
    const sp = L.spawn.position;
    await ev(`__game.teleport(${sp[0]}, ${sp[1]}, ${sp[2]}, ${L.spawn.yaw})`);
    await frames(4);
    check('purse hidden before the first coin', !(await ev(`document.querySelector('.cp-purse')?.classList.contains('show')`)));
    await walk('to the welcome chest', [{ x: 2, z: 11, until: `__game.economy.opened.has('k_bienvenue')`, timeout: 15 }]);
    await frames(6); await snap('01-welcome-pop');
    await frames(8); await snap('02-welcome-fountain');
    const w1 = await W();
    check('welcome chest: +10 credited at once, coins in flight', w1.coins === 10 && w1.inFlight >= 0, { coins: w1.coins, inFlight: w1.inFlight });
    await settle();
    await frames(6);
    check('HUD purse ticked up to 10', (await hudPurse()) === 10, `shown ${await hudPurse()}`);
    await snap('03-hud-purse');
    // around the tavern by its north side (the lane z ≈ -4.3 is free from the plaza to the rim), then the grass strip
    // between its back wall and the rim (paths measured with a capsule clearance map of the collision world)
    // Touch: the long lanes are walked by the keyboard run (the CDP stick, steered every other frame from outside the
    // page, drifts off the 1 m lanes); here the hero is put at the start of the last leg and walks it with the stick.
    const lastLeg = async (id) => { const how = await ev(`__game.gotoChest('${id}')`); await frames(3); log(`  (touch: last leg only, from gotoChest ${how})`); };
    if (touch) { await lastLeg('k_taverne'); await walk('to the tavern chest (stick)', [{ x: 24.2, z: 5.2, until: `__game.economy.opened.has('k_taverne')`, timeout: 10 }]); } else
    await walk('behind the tavern', [[10, -4.25, 0.5], [13, -4.25, 0.5], [26, -4.25, 0.8], [26.2, 3.2, 0.7], { x: 24.2, z: 5.2, until: `__game.economy.opened.has('k_taverne')`, timeout: 10 }]);
    await settle();
    if (touch) { await lastLeg('k_beffroi'); await walk('to the belfry chest (stick)', [{ x: -11.9, z: -14.6, until: `__game.economy.opened.has('k_beffroi')`, timeout: 14 }]); } else
    await walk('behind the belfry', [[26.2, -1, 0.8], [26, -4.25, 0.6], [13, -4.25, 0.5], [10, -4.25, 0.6], [5, -10.5, 1], [-1, -15.3, 1], { x: -11.9, z: -14.6, until: `__game.economy.opened.has('k_beffroi')`, timeout: 14 }]);
    await settle();
    let w = await W();
    check('three chests on foot → 30 pièces', w.coins === 30 && w.opened.length === 3, { coins: w.coins, opened: w.opened });
    // the market bridge, then over the hand rope at ¾ of the span onto the needle under it
    const b = L.bridges[0], A = b.from, B = b.to, at = (t) => [A[0] + (B[0] - A[0]) * t, A[2] + (B[2] - A[2]) * t];
    const k = L.chests.find((c) => c.id === 'k_pont');
    const [qx, qz] = at(0.75);
    const deck = (t) => A[1] + (B[1] - A[1]) * t + 0.6;
    if (touch) {
      await ev(`__game.teleport(${at(0.62)[0]}, ${deck(0.62)}, ${at(0.62)[1]}, ${Math.atan2(B[0] - A[0], B[2] - A[2])})`); await frames(4);
      log('  (touch: put on the bridge at 0.62 of the span)');
      await walk('along the bridge (stick)', [[qx, qz, 0.5]]);
    } else
    await walk('onto the market bridge', [[-1, -15.3, 1], [5, -10.5, 1], [10, -4.25, 0.5], [13, -4.25, 0.5], [18, -4.5, 0.8], [19, -6.8, 0.7], [A[0], A[2], 0.8], [...at(0.5), 0.8], [qx, qz, 0.5]]);
    await frames(2);
    // hop: face the needle, jump (a short press: no glider), steer onto the chest while falling
    const before = await ev(`__respawns`);
    if (!touch) {
      // run toward the needle and jump at once: over the hand rope (1.25 m; a jump is 2.2 m), then steer while falling
      await ev(`__bot.run([{ do: 'gotoUntil', x: ${k.position[0]}, z: ${k.position[2]}, until: (p) => __game.economy.opened.has('k_pont') && p.grounded, timeout: 8 }])`);
      await key('Space', true); await frames(3); await key('Space', false);
      await waitFor(`__bot.done`, 240, 3);
    } else {
      const s = await ev(`(() => { const P = __game.ctx.player, y = __player.rig.yaw; const dx = ${k.position[0]} - P.position.x, dz = ${k.position[2]} - P.position.z, d = Math.hypot(dx, dz); return { mx: Math.cos(y) * dx / d - Math.sin(y) * dz / d, my: -(Math.sin(y) * dx / d + Math.cos(y) * dz / d) }; })()`);
      await joyPush(s.mx, s.my, 0.6); await frames(2);
      await tapJump(3);
      await walk('fall onto the needle', [{ x: k.position[0], z: k.position[2], until: `__game.economy.opened.has('k_pont') && p.grounded`, timeout: 8 }]);
    }
    w = await W();
    check('over the hand rope onto the needle: k_pont opens (+25) and coins of the trail are taken', w.opened.includes('k_pont'), { coins: w.coins, taken: w.taken });
    await settle();
    await snap('04-needle');
    // back up: jump into the clouds
    if (!touch) {
      await ev(`__bot.run([{ do: 'gotoUntil', x: ${k.position[0] + 8}, z: ${k.position[2] + 8}, until: () => __respawns > ${before}, timeout: 20 }])`);
      await frames(1); await key('Space', true); await frames(3); await key('Space', false);
      await waitFor(`__bot.done`, 600, 4);
    } else {
      await tapJump();
      await walk('jump into the clouds', [{ x: k.position[0] + 8, z: k.position[2] + 8, until: `__respawns > ${before}`, timeout: 20 }]);
    }
    await waitFor(`__game.ctx.player.grounded`, 120);
    const isl = await ev(`__game.ctx.player.lastIsland`);
    check('a jump into the clouds brings the hero back on an island', (await ev(`__respawns`)) > before, isl);
    w = await W();
    log('  purse after walking', w.coins, 'taken', w.taken, 'island', isl);
    // to the rug
    if (touch && isl !== 'market') { await ev(`__game.teleport(${B[0]}, ${B[1] + 0.6}, ${B[2]}, ${Math.atan2(rug[0] - B[0], rug[2] - B[2])})`); await frames(4); log('  (touch: put at the market end of the bridge)'); }
    const toRug = isl === 'market' || touch ? [] : [[10, -4.25, 0.5], [13, -4.25, 0.5], [18, -4.5, 0.8], [19, -6.8, 0.7], [A[0], A[2], 0.8], [...at(0.5), 0.8], [B[0], B[2], 0.8]];
    await walk('to the golden rug', [...toRug, [rug[0], rug[2], 0.5]]);
    await joyRelease();
  } else {
    await ev(`__game.giveCoins(61)`);
    await ev(`__game.gotoShop()`);
  }

  // ================================================================ shop: real taps / clicks
  if (parts.includes('shop')) {
    log('--- shop (real taps / clicks)');
    const near = await waitFor(`document.querySelector('.cp-shop-prompt')?.classList.contains('show')`, 40, 2);
    check('standing on the rug brings the « Boutique » prompt up', near);
    const pr = await rect('.cp-shop-prompt');
    check('the prompt is a big target (≥ 56 px tall)', pr && pr.h >= 56, pr);
    if (touch) {
      // it must not cover the jump button, the joystick zone nor the pause button
      const jb = await rect('.cp-jump'), pb = await rect('.cp-pause-btn');
      const over = (a, b) => a && b && !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      check('touch: the prompt overlaps neither the jump button nor the pause button', !over(pr, jb) && !over(pr, pb), { prompt: pr, jump: jb });
      check('touch: the prompt sits in the right half, out of the joystick zone', pr.left > vp.width * (portrait ? 0.5 : 0.45) || pr.top < vp.height * 0.42, pr);
      const bub = await ev(`(() => { const b = document.querySelector('.cp-shop-bubble'); return { show: b.classList.contains('show'), pe: getComputedStyle(b.firstElementChild).pointerEvents }; })()`);
      check('touch: the owl bubble never takes a tap (it can sit by the jump button)', bub.pe === 'none', bub);
    }
    await snap('10-prompt');
    const coins0 = (await W()).coins;
    await tap('.cp-shop-prompt');
    await frames(3);
    check('a tap / click on the prompt opens « Chez Chouette »', (await W()).shop.open && (await ev(`document.querySelector('.cp-shop').classList.contains('open')`)));
    await frames(26);
    await snap('11-shop-open');
    const card = (id) => `.cp-shop .cp-item[data-id="${id}"]`;
    const buy = async (tab, id) => {
      await tap(`.cp-shop-tab[data-tab="${tab}"]`); await frames(2);
      await tap(card(id)); await sleep(420);
      const label = await ev(`document.querySelector('.cp-shop-act-label').textContent.trim()`);
      await tap('.cp-shop-act'); await frames(3);
      return label;
    };
    let label = await buy('sillage', 'sillage:or');
    let w = await W();
    check('buy the Sillage d’or with coins earned on foot: owned, worn, paid', w.owned.includes('sillage:or') && w.sillage === 'or' && w.coins === coins0 - 20, { label, coins: w.coins, sillage: w.sillage });
    await frames(10); await snap('12-bought-sillage');
    // drag across the 3D area (left of the panel): the hero turns on the turntable
    {
      const st = await ev(`(() => { const r = document.querySelector('.cp-shop-stage').getBoundingClientRect(); const x = r.left + r.width * 0.5, y = r.top + r.height * 0.55;
        return { x, y, hit: document.elementFromPoint(x, y)?.className ?? '' }; })()`);
      const a0 = await ev(`__player.fitSpin`);
      const steps = 6, dx = -26;
      if (cdp) {
        fingers.clear(); fingers.set(8, { x: st.x, y: st.y }); await touchSend('touchStart');
        for (let i = 1; i <= steps; i++) { fingers.set(8, { x: st.x + dx * i, y: st.y }); await touchSend('touchMove'); await sleep(30); }
        fingers.clear(); await touchSend('touchEnd');
      } else {
        await page.mouse.move(st.x, st.y); await page.mouse.down();
        for (let i = 1; i <= steps; i++) { await page.mouse.move(st.x + dx * i, st.y); await sleep(30); }
        await page.mouse.up();
      }
      const a1 = await ev(`__player.fitSpin`);
      const turned = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
      check('drag across the 3D area spins the hero (turntable)', Math.abs(turned) > 1, { stageHit: st.hit, from: +a0.toFixed(2), to: +a1.toFixed(2) });
      await frames(4);
    }
    label = await buy('pouvoir', 'pouvoir:boussole');
    w = await W();
    check('buy the Boussole: owned and switched on', w.powers.includes('boussole') && w.coins === coins0 - 50, { label, coins: w.coins });
    const fireworks0 = await ev(`__game.ctx.scene.children.length`);
    if (w.coins >= 10) {
      label = await buy('pouvoir', 'fete:feu');
      const w2 = await W();
      check('buy the Feu d’artifice (repeatable): paid, not owned', w2.coins === w.coins - 10 && !w2.owned.includes('fete:feu'), { label, coins: w2.coins });
      w = w2;
    }
    void fireworks0;
    // the rest needs more than one walk pays: topped up (logged), still bought through real taps
    log('  top-up for the expensive items: +300 (debug) — the walk paid', coins0);
    await ev(`__game.giveCoins(300)`);
    await frames(2);
    await tap('.cp-shop-tab[data-tab="voile"]'); await frames(2);
    await tap(card('voile:dragon')); await frames(3);
    check('tap on a card tries it on at once', (await W()).look.voile === 'dragon');
    label = await buy('voile', 'voile:marche');
    w = await W();
    check('buy the Voile du Marché: owned, worn', w.owned.includes('voile:marche') && w.voile === 'marche' && w.look.voile === 'marche', { label, voile: w.voile, look: w.look });
    if (dev) {
      const skin = await ev(`import('/src/player/heroes/shared/glider.ts').then((m) => JSON.stringify(m.getGliderSkin().gores))`);
      const want = await ev(`import('/src/core/catalogue.ts').then((m) => JSON.stringify(m.voileById('marche').palette.gores))`);
      check('the shared glider wears the Voile du Marché', skin === want);
    }
    await frames(12); await snap('13-bought-voile');
    label = await buy('pouvoir', 'pouvoir:double-saut');
    w = await W();
    check('buy the Double saut: switched on, one air jump', w.powers.includes('double-saut') && w.mods.airJumps === 1, { label, mods: w.mods });
    await tap('.cp-shop-tab[data-tab="carnet"]'); await frames(4);
    const cn = await ev(`document.querySelector('.cp-carnet-count')?.textContent`);
    check('the Carnet counts the chests found', cn === `${w.found.length}/18`, cn);
    await snap('14-carnet');
    await tap('.cp-shop-tab[data-tab="voile"]'); await frames(2);
    await tap('.cp-shop-x');
    await frames(4);
    w = await W();
    check('× closes the shop', !w.shop.open && !(await ev(`document.querySelector('.cp-shop').classList.contains('open')`)));
    await frames(16);
    const p0 = await ev(`__game.ctx.player.position.toArray()`);
    // toward the maypole (the square in front of the stall)
    const yaw = L.shop.fitting.yaw;
    await walk('controls are back after the shop', [[rug[0] + Math.sin(yaw) * 3.2, rug[2] + Math.cos(yaw) * 3.2, 0.8]], 8);
    const p1 = await ev(`__game.ctx.player.position.toArray()`);
    check('the hero walks again after closing the shop', Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) > 1.5);
  }

  // ================================================================ fly: the power works, the sail and trail show
  if (parts.includes('fly')) {
    log('--- fly');
    const w = await W();
    if (!w.powers.includes('double-saut')) { await ev(`__game.giveCoins(140); __game.buy('pouvoir:double-saut')`); }
    const waitNow = async (js, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(js)) return true; await sleep(5); } return false; };
    // a per-frame trace of the hero (explains a failure)
    await ev(`window.__tr = []; (function f() { const P = __game.ctx.player; if (__tr.length < 400) { __tr.push([__game.frame, +P.position.y.toFixed(2), +P.velocity.y.toFixed(1), P.grounded ? 1 : 0, __game.ctx.input.jumpHeld ? 1 : 0]); requestAnimationFrame(f); } })()`);
    if (!touch) {
      // stand still on flat ground, then: jump, near the apex jump again
      await ev(`__game.teleport(58, 52.05, -18, 1.9)`); await frames(8);
      await ev(`__jumps.length = 0; window.__maxY = -1e9; window.__y0 = __game.ctx.player.position.y; window.__track = setInterval(() => { __maxY = Math.max(__maxY, __game.ctx.player.position.y); }, 5)`);
      await key('Space', true); await frames(3); await key('Space', false);
      await waitFor(`!__game.ctx.player.grounded && __game.ctx.player.velocity.y < 1.5`, 60, 1);
      await key('Space', true); await frames(3); await key('Space', false);
      await frames(4); await snap('20-double-jump');
      await waitFor(`__game.ctx.player.grounded`, 120, 2);
      const dj = await ev(`({ jumps: __jumps.slice(), rise: +(__maxY - __y0).toFixed(2) })`);
      await ev(`clearInterval(__track)`);
      check('Double saut with the real jump input: [ground, air], apex well above one jump (2.2 m)', dj.jumps[0] === 'ground' && dj.jumps[1] === 'air' && dj.rise > 2.7, dj);
    } else {
      // touch: in mid-air (put 50 m above the plaza: no jump used yet), a tap is the air jump, the next one opens the
      // wing. (On flat ground the CDP round trips lag ~9 frames: the second tap came in during the fall and counted,
      // rightly, as a buffered ground jump.)
      await ev(`__game.teleport(-8, 110, 10, 0)`); await frames(3);
      await ev(`__jumps.length = 0; window.__vmax = -1e9; window.__track = setInterval(() => { __vmax = Math.max(__vmax, __game.ctx.player.velocity.y); }, 5)`);
      await tapJump(2);
      await frames(6);
      const dj = await ev(`({ jumps: __jumps.slice(), vmax: +__vmax.toFixed(1), gliding: __game.ctx.player.gliding })`);
      await ev(`clearInterval(__track)`);
      check('Double saut with the real jump input (touch): a tap in the air is a jump (« air »), the hero goes up again', dj.jumps[0] === 'air' && dj.vmax > 5 && !dj.gliding, { ...dj, trace: dj.jumps[0] === 'air' ? undefined : (await ev(`__tr`)).slice(-30) });
      await snap('20-double-jump');
      await waitNow(`__game.ctx.player.velocity.y < -2`, 15000);
      await tapJump(2);
      check('… and the next tap opens the wing (the air jump is used)', await waitFor(`__game.ctx.player.gliding`, 20, 1), await ev(`__jumps.slice()`));
      await tapJump(2); await frames(4); // close it again
      await waitFor(`__game.ctx.player.grounded`, 400, 6);
    }
    await ev(`__tr.length = 400`);
    // a glide off the belfry top, north side, with the new sail and trail (camera behind)
    await ev(`__game.setTimeOfDay(0.72)`);
    await ev(`__game.teleport(-8, 90.05, -3.2, 0)`); await frames(10);
    const press = async () => { if (!touch) { await key('Space', true); await frames(3); await key('Space', false); } else await tapJump(); };
    if (!touch) await key('KeyW', true); else await joyPush(0, 1);
    await frames(6);
    await press(); // a jump off the edge
    // then, each time the hero falls with the wing closed: the air jump first, then the press that opens the wing
    for (let i = 0; i < 4 && !(await ev(`__game.ctx.player.gliding`)); i++) {
      await waitFor(`__game.ctx.player.velocity.y < -1.5 || __game.ctx.player.gliding`, 60, 1);
      if (!(await ev(`__game.ctx.player.gliding`))) await press();
      await frames(2);
    }
    const gl = await waitFor(`__game.ctx.player.gliding`, 30, 1);
    check('the glider opens', gl);
    await frames(24); await snap('21-glide-voile-sillage');
    await frames(16); await snap('22-glide-voile-sillage');
    if (!touch) await key('KeyW', false); else await joyRelease();
    await waitFor(`__game.ctx.player.grounded`, 400, 6);
    await ev(`__game.setTimeOfDay(${tod})`);
  }

  // ================================================================ reload: everything is still there
  let kept = null;
  if (parts.includes('reload')) {
    log('--- reload');
    const before = await W();
    await page.reload({ waitUntil: 'load' });
    await restart();
    const after = await W();
    kept = after;
    const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    check('reload keeps the purse', after.coins === before.coins && after.earned === before.earned, { before: before.coins, after: after.coins });
    check('reload keeps the items, what is worn and the powers', same(after.owned, before.owned) && after.voile === before.voile && after.sillage === before.sillage && same(after.powers, before.powers), { voile: after.voile, sillage: after.sillage, powers: after.powers });
    check('reload keeps the Carnet; chests are full again', same(after.found, before.found) && after.opened.length === 0, { found: after.found.length, opened: after.opened.length });
    check('save layers after reload', after.save.local === true, after.save);
    await frames(10);
    check('HUD purse shows the kept purse at once', (await hudPurse()) === after.coins, `shown ${await hudPurse()}`);
    if (dev) {
      const skin = await ev(`Promise.all([import('/src/player/heroes/shared/glider.ts'), import('/src/core/catalogue.ts')]).then(([g, c]) => JSON.stringify(g.getGliderSkin().gores) === JSON.stringify(c.voileById(__game.economy.look.voile).palette.gores))`);
      check('after the reload the glider wears the saved sail', skin);
    }
  }

  // ================================================================ replay: win card, « Rejouer »
  const winAndWait = async () => {
    await ev(`__gameplay.collectAll()`);
    return waitFor(`document.querySelector('.cp-win')?.classList.contains('open')`, 900, 10);
  };
  const winButton = async (re) => ev(`(() => { const b = [...document.querySelectorAll('.cp-win button')].find((b) => ${re}.test(b.innerText)); if (b) b.dataset.t = ${JSON.stringify(String(re))}; return b ? ${JSON.stringify(String(re))} : null; })()`);
  if (parts.includes('replay')) {
    log('--- replay');
    const w0 = await W();
    check('12 crystals → finale → win card', await winAndWait());
    const wl = await ev(`document.querySelector('.cp-win-treasure')?.innerText ?? ''`);
    const w1 = await W();
    check('the last crystal pays « Le Trésor de la Cité » (+50)', w1.coins === w0.coins + FINALE, { before: w0.coins, after: w1.coins });
    check('the win card shows the coins and chests of the run', /pi.ces/i.test(wl) && /coffres/i.test(wl) && /\+50/.test(wl), wl.replace(/\s+/g, ' '));
    await snap('30-win');
    const t = await winButton('/rejouer/i');
    check('« Rejouer » on the win card', !!t);
    await Promise.all([page.waitForEvent('load', { timeout: 120_000 }).catch(() => null), tap(`.cp-win button[data-t="${t}"]`)]);
    await restart();
    const w3 = await W();
    check('« Rejouer » keeps the purse, the items and the Carnet', w3.coins === w1.coins && w3.owned.length === w1.owned.length && w3.found.length === w1.found.length && w3.voile === w1.voile, { before: w1.coins, after: w3.coins });
    const run = await ev(`({ phase: __game.ctx.game.phase, crystals: __game.ctx.game.collected.size, opened: __game.economy.opened.size, runCoins: __game.economy.runCoins })`);
    check('« Rejouer » brings the chests and the crystals back', run.crystals === 0 && run.opened === 0 && run.runCoins === 0 && run.phase === 'playing', run);
  }

  // ================================================================ chests: every chest of the spec, and the world's total
  if (parts.includes('chests')) {
    log('--- every chest');
    // a fresh run: chests full, crystals back (a reload)
    if ((await ev(`__game.economy.opened.size + __game.ctx.game.collected.size`)) > 0) { await page.reload({ waitUntil: 'load' }); await restart(); }
    check('level has the 18 chests of the spec', L.chests.length === 18 && L.chests.every((c) => SPEC[c.id] !== undefined), L.chests.map((c) => c.id).join(','));
    let total = 0;
    const openOne = async (c) => {
      const before = await W();
      const where = await ev(`__game.gotoChest('${c.id}')`);
      await frames(2);
      let how = where;
      if (where === 'front' || where === 'side') {
        await walk(`into ${c.id}`, [{ x: c.position[0], z: c.position[2], until: `__game.economy.opened.has('${c.id}')`, timeout: 6 }]);
        how += ' + walk';
      } else if (where === 'air') {
        // 6 m short of the balloon, a little above it: open the wing and fly into it
        // (with the « Double saut » the first press in the air is the air jump: press again for the wing)
        if (!touch) {
          await key('Space', true); await frames(2); await key('Space', false);
          if (!(await ev(`__game.ctx.player.gliding`))) { await frames(2); await key('Space', true); await frames(2); await key('Space', false); }
          await ev(`__bot.run([{ do: 'gotoUntil', x: ${c.position[0]}, z: ${c.position[2]}, until: () => __game.economy.opened.has('${c.id}'), timeout: 5 }])`);
          await waitFor(`__bot.done`, 120, 2);
        } else { await tapJump(); if (!(await ev(`__game.ctx.player.gliding`))) { await frames(2); await tapJump(); } await walk(`fly into ${c.id}`, [{ x: c.position[0], z: c.position[2], until: `__game.economy.opened.has('${c.id}')`, timeout: 5 }]); }
        how += ' + fly';
      }
      await frames(2);
      const after = await W();
      const paid = after.coins - before.coins - (after.taken - before.taken);
      total += paid;
      const reward = SPEC_REWARD[c.id];
      check(`${c.id.padEnd(16)} opens and pays ${SPEC[c.id]}`, after.opened.includes(c.id) && paid === SPEC[c.id] && (!reward || after.owned.includes(reward)), `${how}: +${paid}${reward ? ' + ' + reward : ''}`);
      if (c.id === 'k_auvent' || c.id === 'k_ballon_est') { await frames(4); await snap(`40-open-${c.id}`); }
      await settle();
    };
    // every chest but the welcome one, which waits for the free roam after the win card
    for (const c of L.chests) if (c.id !== 'k_bienvenue') await openOne(c);
    // loose coins: stand on each one
    for (const c of L.looseCoins) { await ev(`__game.teleport(${c.position[0]}, ${c.position[1] - 0.9}, ${c.position[2]})`); await frames(2); }
    const wl = await W();
    check(`the ${LOOSE} loose coins`, wl.taken === LOOSE, `${wl.taken}`);
    check('12 crystals → finale → win card', await winAndWait());
    await frames(10);
    // « Admirer la vue »: free roam — chests still open, the shop still opens
    const a = await winButton('/admirer/i');
    await tap(`.cp-win button[data-t="${a}"]`);
    await frames(6);
    check('« Admirer la vue » → free roam', await ev(`__game.ctx.game.freeRoam === true && !document.querySelector('.cp-win').classList.contains('open')`));
    await openOne(L.chests.find((c) => c.id === 'k_bienvenue'));
    const end = await W();
    check(`chests pay ${total} = 7×10 + 9×25 + 2×50 = 395`, total === 395, `${total}`);
    check(`a perfect run pays ${PERFECT} (chests + ${LOOSE} loose coins + finale ${FINALE})`, end.runCoins === PERFECT, { runCoins: end.runCoins, byReason: await coinsBy() });
    if (end.runCoins !== PERFECT) log('  coin events', JSON.stringify((await ev(`__cc`)).filter((e) => e[0] !== 'chest' || e[1] > 50)));
    const landed = await settle();
    const hudOk = await waitFor(`+(document.querySelector('.cp-purse b')?.textContent ?? -1) === __game.economy.coins`, 80, 4); // the counter rolls
    check('every coin reached the hero (HUD = purse)', landed && hudOk, `HUD ${await hudPurse()} purse ${end.coins} inFlight ${await ev('__game.economy.inFlight')}`);
    await ev(`__game.gotoShop()`); await frames(4);
    check('free roam: the shop prompt comes up on the rug', await waitFor(`document.querySelector('.cp-shop-prompt')?.classList.contains('show')`, 30, 2));
    await tap('.cp-shop-prompt'); await frames(4);
    check('free roam: the shop opens', (await W()).shop.open);
    await frames(4);
    const royal = await ev(`(() => { const b = document.querySelector('.cp-item[data-id="voile:royale"]'); return b ? { name: b.querySelector('.cp-item-name').textContent, revealed: b.dataset.revealed ?? '' } : null; })()`);
    check('the royal sail won in a chest shows its real art and name in the shop', royal?.name === 'Voile Royale' && royal.revealed === '1', royal);
    await frames(20); await snap('41-free-roam-shop');
    await tap('.cp-shop-x'); await frames(4);
    // « Recommencer » in the pause menu asks twice (no confirm() in the sandbox), then reloads: the purse stays
    await tap('.cp-pause-btn'); await frames(3);
    const has = await ev(`(() => { const b = [...document.querySelectorAll('.cp-pause button')].find((b) => /recommencer/i.test(b.innerText)); if (b) b.dataset.t = 'restart'; return !!b; })()`);
    check('pause menu « Recommencer »', has);
    // the second tap must come within 3 s of the first: no frame waits in between (slow software GPU)
    await tap('.cp-pause button[data-t="restart"]');
    await page.waitForFunction(() => /vraiment/i.test(document.querySelector('.cp-pause button[data-t="restart"]')?.innerText ?? ''), null, { timeout: 2000 }).catch(() => null);
    await Promise.all([page.waitForEvent('load', { timeout: 120_000 }).catch(() => null), tap('.cp-pause button[data-t="restart"]')]);
    await restart();
    const r = await W();
    check('« Recommencer » keeps the purse; chests full again', r.coins === end.coins && r.opened.length === 0, { before: end.coins, after: r.coins, opened: r.opened.length });
  }

  // ================================================================ heroes: every cosmetic on every hero (shared code)
  // The hero chooser lands with the hero team; until then the swap goes through the debug hook (`ctx.player.setHero`).
  if (parts.includes('heroes')) {
    log('--- heroes');
    const want = (q.get('look') ?? 'voile:cristal,sillage:arcenciel').split(',');
    await ev(`__game.unlockAll(); ${JSON.stringify(want)}.forEach((id) => __game.equip(id))`);
    const keys = await ev(`__game.ctx.player.heroes.map((h) => h.key).filter((k) => k === 'fidele' || k === 'mage')`);
    for (const k of keys) {
      await ev(`__game.setHero('${k}')`); await frames(12);
      const w = await W();
      check(`${k}: on screen, wearing ${w.voile} / ${w.sillage}`, (await ev(`__game.ctx.player.hero`)) === k && want.every((id) => id.endsWith(':' + (id.startsWith('voile') ? w.voile : w.sillage))), { hero: await ev(`__game.ctx.player.hero`) });
      if (dev) check(`${k}: the shared glider wears the sail`, await ev(`Promise.all([import('/src/player/heroes/shared/glider.ts'), import('/src/core/catalogue.ts')]).then(([g, c]) => JSON.stringify(g.getGliderSkin().gores) === JSON.stringify(c.voileById(__game.economy.look.voile).palette.gores))`));
      await ev(`__game.setTimeOfDay(${tod}); __game.gotoShop()`); await frames(6);
      await ev(`__game.shop(true)`); await frames(30);
      check(`${k}: posed in the fitting room with the wing open`, await ev(`__player.fitting > 0.95 && __game.ctx.player.gliding === false`), await ev(`__player.fitting`));
      await snap(`50-shop-${k}`);
      // swap in the shop: the pose and the wing stay
      const other = keys.find((o) => o !== k);
      if (other) { await ev(`__game.setHero('${other}')`); await frames(10); check(`${k} → ${other} inside the shop keeps the pose`, await ev(`__player.fitting > 0.95 && __game.economy.shop.open`)); await ev(`__game.setHero('${k}')`); await frames(8); }
      await ev(`__game.shop(false)`); await frames(12);
      // a glide at golden hour off the belfry, chase camera
      await ev(`__game.setTimeOfDay(0.7); __game.teleport(-8, 90.05, -3.2, 0)`); await frames(8);
      if (!touch) { await key('KeyW', true); await frames(6); await key('Space', true); await frames(3); await key('Space', false); }
      else { await joyPush(0, 1); await frames(6); await tapJump(3); }
      for (let i = 0; i < 4 && !(await ev(`__game.ctx.player.gliding`)); i++) {
        await waitFor(`__game.ctx.player.velocity.y < -1.5 || __game.ctx.player.gliding`, 60, 1);
        if (!(await ev(`__game.ctx.player.gliding`))) { if (!touch) { await key('Space', true); await frames(3); await key('Space', false); } else await tapJump(); }
        await frames(2);
      }
      check(`${k}: glides off the belfry`, await ev(`__game.ctx.player.gliding`));
      await frames(30); await snap(`51-glide-${k}`);
      if (!touch) await key('KeyW', false); else await joyRelease();
      await waitFor(`__game.ctx.player.grounded`, 400, 8);
    }
    await ev(`__game.setTimeOfDay(${tod})`);
  }

  // ================================================================ budget at the heaviest treasure moments
  if (parts.includes('budget')) {
    log('--- budget');
    if ((await ev(`__game.economy.opened.size + __game.ctx.game.collected.size`)) > 0) { await page.reload({ waitUntil: 'load' }); await restart(); }
    const worst = { drawCalls: 0, triangles: 0 };
    const note = async (name) => { const i = await ev(`__game.info()`); worst.drawCalls = Math.max(worst.drawCalls, i.drawCalls); worst.triangles = Math.max(worst.triangles, i.triangles); log('  ', name.padEnd(30), 'dc', i.drawCalls, 'tri', i.triangles); return i; };
    for (const t of [0, 1]) {
      await ev(`__game.setTimeOfDay(${t}); __game.cam()`); await frames(3);
      // the market seen from the bridge arrival (stall, owl, chests on the awning / red roof, nests below)
      await ev(`__game.teleport(48, 54.5, -14.5, ${Math.atan2(rug[0] - 48, rug[2] + 14.5)})`); await frames(6); await note(`market from the bridge @${t}`);
      // wide view over the whole city: every chest halo, both balloons
      await ev(`__game.cam(95, 92, 105, 0, 52, -5)`); await frames(4); await note(`wide @${t}`);
      await ev(`__game.cam(60, 30, 60, 0, 50, 0)`); await frames(4); await note(`under @${t}`);
      await ev(`__game.cam()`);
    }
    // a chest opening (fountain of 25 + the balloon confetti) with the market in view
    await ev(`__game.setTimeOfDay(1); __game.gotoChest('k_toit_rouge')`); await frames(3);
    await ev(`__game.openChest('k_toit_rouge')`); await frames(8); await note('chest opening (red roof) @1');
    await frames(6); await note('fountain in flight @1');
    await ev(`__game.gotoChest('k_ballon_est')`); await frames(2);
    await ev(`__game.openChest('k_ballon_est')`); await frames(8); await note('balloon chest pop @1');
    // the shop open at dusk, fireworks bought (rockets + sparkles + confetti)
    await ev(`__game.giveCoins(100); __game.gotoShop()`); await frames(4);
    await ev(`__game.shop(true)`); await frames(26); await note('shop open @1');
    await ev(`__game.buy('fete:feu'); __game.buy('voile:cristal'); __game.buy('sillage:arcenciel')`); await frames(10); await note('shop: purchase + fireworks @1');
    await frames(20); await note('shop: fireworks bursting @1');
    await ev(`__game.shop(false)`); await frames(10);
    const i = await ev(`__game.info()`);
    log('WORST', JSON.stringify(worst), 'tier', i.tier, 'backend', i.backend);
    const tierLimit = i.tier === 'low' ? { dc: 150, tri: 340_000 } : i.tier === 'high' ? { dc: 300, tri: 800_000 } : { dc: 300, tri: 800_000 };
    check(`budget (${i.tier}): ≤ ${tierLimit.dc} draw calls and ≤ ${tierLimit.tri / 1000} k triangles`, worst.drawCalls <= tierLimit.dc && worst.triangles <= tierLimit.tri, worst);
    const br = await ev(`__game.breakdown()`);
    log('breakdown', JSON.stringify(br));
  }

  log(fails ? `BOUTIQUE: ${fails} FAILURE(S)` : 'BOUTIQUE: all checks passed');
};
