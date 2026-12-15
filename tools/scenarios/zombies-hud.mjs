// The HUD of « La Nuit des Zombies », driven with fake survival states (`__game.ctx.zombies = {…}`) and fake events,
// plus the attack / weapon controls through real input. Run in the zombie world:
//   node tools/shot.mjs --params "monde=zombies" --script tools/scenarios/zombies-hud.mjs --out shots/interface/hud/x.png [--device mobile|portrait]
// Optional params: `only=states,input,touch,end` (comma list), `tag=` (prefix of the pictures).
// Desktop runs the keyboard / mouse / wheel / gamepad checks; touch devices run the « attaque » button with CDP
// multi-touch while the joystick is held, and a tap on the weapon bar.
export default async ({ page, shot, ev, frames, sleep, log, context }) => {
  const q = new URL(page.url()).searchParams;
  const only = (q.get('only') ?? 'states,input,touch,end').split(',');
  const tag = q.get('tag') ?? 'hud';
  const vp = page.viewportSize();
  const touch = await ev(`matchMedia('(pointer: coarse)').matches || !!__game.ctx.quality.isTouch`);
  const portrait = vp.height > vp.width;
  const fails = [];
  const check = (ok, what, detail = '') => { log(ok ? '  ok  ' : '  FAIL', what, detail); if (!ok) fails.push(what); };
  const rect = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return { x: r.x, y: r.y, w: r.width, h: r.height, vis: s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.5 }; })()`);
  const overlap = (a, b) => a && b && a.w > 0 && b.w > 0 && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  /** The banner on screen right now (its lettering's text), or null. */
  const bannerUp = () => ev(`document.querySelector('.cz-banner.show .cz-banner-title')?.getAttribute('aria-label') ?? null`);
  const onScreen = (r) => r && r.x >= -1 && r.y >= -1 && r.x + r.w <= vp.width + 1 && r.y + r.h <= vp.height + 1;

  check((await ev(`__game.ctx.world`)) === 'zombies', 'zombie world loaded');
  await ev(`document.getElementById('boot').style.display = 'none'`);
  // A fake survival state: every field of ZombieGameState, methods recorded in window.__zrec.
  await ev(`(() => {
    window.__zrec = { select: [], cycle: [], restart: 0 };
    const hint = (id, text, dx, dz) => ({ id, text, dx, dz, distance: Math.hypot(dx, dz) });
    window.__hints = {
      epee: hint('w_epee', 'Le forgeron a laissé quelque chose près de son enclume…', 14, -14),
      hache: hint('w_hache', 'Au fond du cimetière, une vieille crypte garde un secret.', 61, -28),
    };
    window.__fz = (o = {}) => {
      const s = {
        wave: 0, waves: 5, stage: 'calme', countdown: 25, hearts: 5, maxHearts: 5, alive: 0, left: 0, defeated: 0,
        weapons: ['poings'], weapon: 'poings', ready: 1, caches: new Set(), hint: __hints.epee,
        selectWeapon(k) { __zrec.select.push(k); if (!this.weapons.includes(k)) return false; this.weapon = k; __game.ctx.events.emit('weapon:switched', { key: k }); return true; },
        cycleWeapon(d) { __zrec.cycle.push(d); },
        restart() { __zrec.restart++; Object.assign(this, { wave: 0, stage: 'calme', countdown: 25, hearts: 5, weapons: ['poings'], weapon: 'poings', defeated: 0 }); __game.ctx.game.phase = 'playing'; __game.ctx.player.controllable = true; },
        ...o,
      };
      __game.ctx.zombies = s;
      return true;
    };
    window.__set = (o) => Object.assign(__game.ctx.zombies, o);
    window.__emit = (t, e) => __game.ctx.events.emit(t, { position: __game.ctx.player.position.clone(), ...e });
  })()`);
  await ev(`__fz(); __game.setTimeOfDay(1)`);
  await frames(6);

  if (only.includes('states')) {
    // ---- calm before the first wave: hearts, countdown, the hint with its riddle
    await sleep(800); await frames(3);
    const hearts = await ev(`[...document.querySelectorAll('.cz-heart')].map((h) => h.classList.contains('off') ? 0 : 1).join('')`);
    check(hearts === '11111', 'five full hearts', hearts);
    const wave = await ev(`document.querySelector('.cz-wave').innerText.replace(/\\s+/g, ' ').trim()`);
    check(/Vague 1 \/ 5/.test(wave) && /Première vague dans 25 s/.test(wave), 'calm: « Vague 1 / 5 » + countdown', wave);
    const cache = await rect('.cz-cache');
    check(cache?.vis && /forgeron/.test(await ev(`document.querySelector('.cz-cache').innerText`)), 'cache hint with its riddle');
    const slots = await ev(`[...document.querySelectorAll('.cz-slot')].map((s) => (s.dataset.weapon || '?') + (s.classList.contains('on') ? '*' : '')).join()`);
    check(slots === 'poings*,?,?,?,?', 'weapon bar: fists in hand, four unknown slots', slots);
    // Cité-only UI is hidden; purse + pause stay.
    const hidden = await ev(`['.cp-crystals', '.cp-timer', '.cp-shop-prompt', '.cp-shop-bagbtn'].map((s) => { const e = document.querySelector(s); return !e || getComputedStyle(e).display === 'none' || !e.offsetParent; })`);
    check(hidden.every(Boolean), 'crystals, clock, shop prompt and « Mon sac » hidden', JSON.stringify(hidden));
    check(!!(await rect('.cp-pause-btn'))?.vis, 'pause button stays');
    await ev(`__game.giveCoins(37)`); await frames(20); await sleep(700);
    check(!!(await rect('.cp-purse'))?.vis, 'purse pill stays (coins earned at night)');
    // Nothing overlaps at the top or bottom of the screen.
    const R = {};
    for (const s of ['.cz-hearts', '.cz-wave', '.cz-cache', '.cp-pause-btn', '.cp-purse', '.cz-weapons']) R[s] = await rect(s);
    const pairs = [['.cz-hearts', '.cz-wave'], ['.cz-wave', '.cp-pause-btn'], ['.cz-cache', '.cp-purse'], ['.cz-cache', '.cz-hearts'], ['.cz-wave', '.cp-purse'], ['.cz-cache', '.cp-pause-btn']];
    for (const [a, b] of pairs) check(!overlap(R[a], R[b]), `${a} clear of ${b}`);
    for (const s of Object.keys(R)) check(onScreen(R[s]), `${s} fully on screen`, JSON.stringify(R[s]));
    if (touch) {
      const jump = await rect('.cp-jump'), atk = await rect('.cp-attack');
      check(!overlap(R['.cz-weapons'], jump) && !overlap(R['.cz-weapons'], atk), 'weapon bar clear of the touch buttons');
      check(!overlap(jump, atk), 'attack and jump buttons apart');
    }
    await shot(`${tag}-1-calme`);

    // ---- « Prépare-toi ! » in the last seconds
    await ev(`__set({ countdown: 2.4 })`); await frames(3);
    check(/Prépare-toi/.test(await ev(`document.querySelector('.cz-wave').innerText`)), '« Prépare-toi ! » under 3 s');

    // ---- wave 1: banner, zombies left, compact hint
    await ev(`__set({ wave: 1, stage: 'vague', countdown: 0, left: 6, alive: 3 }); __emit('zombies:wave', { wave: 1, waves: 5, count: 6 })`);
    await sleep(450);
    const b1 = await bannerUp();
    await shot(`${tag}-2-vague`);
    check(b1 === 'VAGUE 1 !', 'banner « Vague 1 ! »', b1);
    const w1 = await ev(`document.querySelector('.cz-wave').innerText.replace(/\\s+/g, ' ')`);
    check(/Vague 1 \/ 5/.test(w1) && /6 zombies/.test(w1), 'wave plate « Vague 1 / 5 · 6 zombies »', w1);
    check(await ev(`document.querySelector('.cz-cache').classList.contains('compact')`), 'hint shrinks to an arrow during a wave');
    await sleep(2600);

    // ---- hurt: two hearts pop, red flash
    await ev(`__set({ hearts: 3, left: 4 }); __emit('player:hurt', { hearts: 3, maxHearts: 5 })`);
    await frames(1); await sleep(120);
    await shot(`${tag}-3-aie`);
    await frames(4);
    const h3 = await ev(`[...document.querySelectorAll('.cz-heart')].map((h) => h.classList.contains('off') ? 0 : 1).join('')`);
    check(h3 === '11100', 'three hearts left', h3);

    // ---- weapon found: banner with the weapon, bar updated, sword in hand
    await ev(`__set({ weapons: ['poings', 'epee'], weapon: 'epee', ready: 0.35, hint: __hints.hache, caches: new Set(['w_epee']) }); __emit('weapon:found', { key: 'epee', cache: 'w_epee' })`);
    await sleep(450);
    const b2 = await bannerUp();
    await shot(`${tag}-4-arme`);
    check(b2 === 'ÉPÉE TROUVÉE !', 'banner « Épée trouvée ! »', b2);
    const s2 = await ev(`[...document.querySelectorAll('.cz-slot')].map((s) => (s.dataset.weapon || '?') + (s.classList.contains('on') ? '*' : '')).join()`);
    check(s2 === 'poings,epee*,?,?,?', 'bar: sword lit and in hand', s2);
    if (touch) check((await ev(`document.querySelector('.cp-attack')?.dataset.weapon`)) === 'epee', 'attack button shows the sword');
    await sleep(2600);

    // ---- one heart left: the plate turns red and beats, faint red edges
    await ev(`__set({ hearts: 1, ready: 1, left: 1 }); __emit('player:hurt', { hearts: 1, maxHearts: 5 })`);
    await frames(3); await sleep(900); await frames(2);
    check(await ev(`document.querySelector('.cz-hearts').classList.contains('last') && document.querySelector('.cz-hud').classList.contains('cz-low')`), 'last heart warning');
    check(/Plus qu’un zombie/.test(await ev(`document.querySelector('.cz-wave').innerText`)), '« Plus qu’un zombie ! »');
    await shot(`${tag}-5-dernier-coeur`);

    // ---- heal, wave cleared, last wave
    await ev(`__set({ hearts: 2 }); __emit('player:heal', { hearts: 2, maxHearts: 5 })`);
    await ev(`__set({ stage: 'calme', countdown: 15, left: 0, alive: 0 }); __emit('zombies:cleared', { wave: 1, waves: 5, next: 15 })`);
    await sleep(450);
    const b3 = await bannerUp();
    await shot(`${tag}-6-terminee`);
    check(b3 === 'VAGUE TERMINÉE !', 'banner « Vague terminée ! »', b3);
    await sleep(2700);
    await ev(`__set({ wave: 5, stage: 'vague', left: 28, alive: 12, weapons: ['poings', 'epee', 'hache', 'arbalete'], weapon: 'arbalete', hint: null }); __emit('zombies:wave', { wave: 5, waves: 5, count: 28 })`);
    await sleep(450);
    const b4 = await bannerUp();
    await shot(`${tag}-7-derniere`);
    check(b4 === 'DERNIÈRE VAGUE !', 'banner « Dernière vague ! »', b4);
    await frames(2);
    check(!(await rect('.cz-cache'))?.vis, 'no hint once every reachable cache is found (hint null)');
    await sleep(2700);
  }

  if (only.includes('input') && !touch) {
    // ---- keyboard / mouse / wheel / gamepad → ctx.input (one-shots are recorded through setters: main.ts clears them every frame)
    await ev(`(() => {
      const inp = __game.ctx.input; window.__irec = { attack: 0, cycle: [], slot: [] };
      let ap = false, wc = 0, ws = -1;
      Object.defineProperty(inp, 'attackPressed', { configurable: true, get: () => ap, set: (v) => { if (v && !ap) __irec.attack++; ap = v; } });
      Object.defineProperty(inp, 'weaponCycle', { configurable: true, get: () => wc, set: (v) => { if (v) __irec.cycle.push(v); wc = v; } });
      Object.defineProperty(inp, 'weaponSlot', { configurable: true, get: () => ws, set: (v) => { if (v >= 0) __irec.slot.push(v); ws = v; } });
    })()`);
    await ev(`__set({ stage: 'vague', hint: null })`);
    const rec = () => ev(`JSON.parse(JSON.stringify(__irec))`);
    const reset = () => ev(`__irec.attack = 0; __irec.cycle.length = 0; __irec.slot.length = 0`);
    await page.mouse.move(vp.width / 2, vp.height / 2);
    await page.keyboard.down('KeyF'); await frames(3);
    const held = await ev(`__game.ctx.input.attackHeld`);
    await page.keyboard.up('KeyF'); await frames(2);
    let r = await rec();
    check(r.attack === 1 && held && !(await ev(`__game.ctx.input.attackHeld`)), 'F: attackPressed once, attackHeld while down', JSON.stringify({ r, held }));
    await reset();
    for (const k of ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Numpad3']) { await page.keyboard.press(k); await frames(1); }
    r = await rec();
    check(r.slot.join() === '0,1,2,3,4,2', 'keys 1–5 (and the keypad) → weaponSlot 0–4', r.slot.join());
    await reset();
    await page.keyboard.press('KeyQ'); await frames(1);
    await page.keyboard.down('Shift'); await page.keyboard.press('KeyQ'); await page.keyboard.up('Shift'); await frames(1);
    r = await rec();
    check(r.cycle.join() === '1,-1', 'Q → next weapon, Shift+Q → previous', r.cycle.join());
    await reset();
    await page.mouse.wheel(0, 120); await frames(2); await sleep(250);
    await page.mouse.wheel(0, -120); await frames(2); await sleep(250);
    await page.mouse.wheel(0, 8); await frames(2);
    r = await rec();
    check(r.cycle.join() === '1,-1', 'mouse wheel → next / previous weapon (a tiny scroll does nothing)', r.cycle.join());
    await reset();
    // A click on the weapon bar takes the weapon in hand (and does not attack).
    await ev(`__set({ weapons: ['poings', 'epee', 'hache'], weapon: 'epee' })`); await frames(2);
    await page.click('.cz-slot[data-slot="2"]', { timeout: 60000 }); await frames(3);
    const sel = await ev(`({ sel: __zrec.select.slice(-1)[0], weapon: __game.ctx.zombies.weapon, on: document.querySelector('.cz-slot.on')?.dataset.weapon })`);
    check(sel.sel === 'hache' && sel.on === 'hache', 'a click on the bar takes the axe in hand', JSON.stringify(sel));
    check((await rec()).attack === 0, 'clicking the bar is not an attack');
    await ev(`__zrec.select.length = 0`);
    await page.click('.cz-slot[data-slot="4"]', { timeout: 60000 }); await frames(2);
    check((await ev(`__game.ctx.zombies.weapon`)) === 'hache', 'an unknown slot does nothing');
    // Gamepad (a fake pad): X attacks, RT attacks, RB / LB cycle.
    await ev(`(() => {
      const btn = () => ({ pressed: false, value: 0, touched: false });
      window.__pad = { id: 'fake', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn), timestamp: 0 };
      navigator.getGamepads = () => [__pad];
      window.dispatchEvent(new Event('gamepadconnected'));
    })()`);
    await frames(3); await reset();
    const press = async (i, on) => { await ev(`__pad.buttons[${i}].pressed = ${on}; __pad.buttons[${i}].value = ${on ? 1 : 0}`); await frames(3); };
    await press(2, true); const gheld = await ev(`__game.ctx.input.attackHeld`); await press(2, false);
    await press(7, true); await press(7, false);
    await press(5, true); await press(5, false);
    await press(4, true); await press(4, false);
    r = await rec();
    check(r.attack === 2 && gheld && r.cycle.join() === '1,-1', 'gamepad: X and RT attack, RB / LB cycle', JSON.stringify({ r, gheld }));
    const bar = await ev(`document.querySelector('.cz-weapons').dataset.dev`);
    check(bar === 'gamepad', 'weapon bar shows LB / RB with a gamepad', bar);
    await shot(`${tag}-8-manette`);
    await ev(`navigator.getGamepads = () => []; __game.ctx.input.lastDevice = 'keyboard'`);
    await frames(3);
    await reset();
    // The click rule: the click that asks for the mouse capture never attacks; once captured (or refused), clicks attack.
    const locked0 = await ev(`document.pointerLockElement === __game.ctx.canvas`);
    if (!locked0) {
      await page.mouse.click(vp.width / 2, vp.height / 2); await frames(4); await sleep(300); await frames(2);
      r = await rec();
      check(r.attack === 0, 'the click that grabs the mouse does not attack', JSON.stringify(r));
    }
    const locked = await ev(`document.pointerLockElement === __game.ctx.canvas`);
    log('  pointer lock after the first click:', locked);
    await page.mouse.down(); await frames(3);
    const mheld = await ev(`__game.ctx.input.attackHeld`);
    await page.mouse.up(); await frames(2);
    r = await rec();
    check(r.attack === 1 && mheld && !(await ev(`__game.ctx.input.attackHeld`)), `next left click attacks (${locked ? 'captured' : 'capture refused'}), held while down`, JSON.stringify({ r, mheld }));
    await reset();
    // The Cité-only one-shots are untouched; attack values are consumed every frame.
    check((await ev(`__game.ctx.input.attackPressed`)) === false, 'attackPressed is a one-shot (cleared every frame)');
  }

  if (only.includes('touch') && touch) {
    // ---- the touch « attaque » button with CDP multi-touch while the joystick is held
    const cdp = await context.newCDPSession(page);
    const pts = new Map();
    const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts.entries()].map(([id, p]) => ({ id, x: p.x, y: p.y, radiusX: 8, radiusY: 8, force: 1 })) });
    const down = async (id, x, y) => { pts.set(id, { x, y }); await send('touchStart'); };
    const move = async (id, x, y) => { pts.set(id, { x, y }); await send('touchMove'); };
    const liftAll = async () => { pts.clear(); await send('touchEnd'); };
    await ev(`__set({ stage: 'vague', weapons: ['poings', 'epee', 'baton'], weapon: 'baton', ready: 0.4, hint: __hints.hache })`);
    await ev(`(() => { const inp = __game.ctx.input; window.__irec = { attack: 0 }; let ap = false;
      Object.defineProperty(inp, 'attackPressed', { configurable: true, get: () => ap, set: (v) => { if (v && !ap) __irec.attack++; ap = v; } }); })()`);
    await frames(4);
    check(await ev(`document.querySelector('.cp-touch').classList.contains('show')`), 'touch layer shown');
    const atk = await rect('.cp-attack');
    check(!!atk && atk.vis, 'attack button on screen', JSON.stringify(atk));
    check((await ev(`document.querySelector('.cp-attack').dataset.weapon`)) === 'baton', 'attack button shows the weapon in hand');
    const ring = await ev(`getComputedStyle(document.querySelector('.cp-attack')).getPropertyValue('--ready').trim()`);
    check(Math.abs(parseFloat(ring) - 0.4) < 0.03, 'readiness ring follows ctx.zombies.ready', ring);
    const jx = portrait ? vp.width * 0.25 : vp.width * 0.18, jy = portrait ? vp.height * 0.78 : vp.height * 0.68;
    await down(1, jx, jy);
    for (let k = 1; k <= 6; k++) { await move(1, jx, jy - k * 12); await sleep(20); }
    await frames(4);
    const ax = atk.x + atk.w / 2, ay = atk.y + atk.h / 2;
    await down(2, ax, ay);
    await frames(3);
    const st = await ev(`({ held: __game.ctx.input.attackHeld, move: __game.ctx.input.move.y, n: __irec.attack, down: document.querySelector('.cp-attack').classList.contains('down') })`);
    check(st.held && st.n === 1 && st.move > 0.9 && st.down, 'attack held with the joystick still pushed', JSON.stringify(st));
    await shot(`${tag}-9-tactile`);
    // slide the thumb on the attack button: the camera turns, the attack stays held
    const yaw0 = await ev(`__player.rig.yaw`);
    for (let k = 1; k <= 6; k++) { await move(2, ax - k * 14, ay); await sleep(30); }
    await frames(3);
    const yaw1 = await ev(`__player.rig.yaw`);
    check(Math.abs(yaw1 - yaw0) > 0.15 && (await ev(`__game.ctx.input.attackHeld`)), 'sliding on the attack button turns the camera', `${yaw0.toFixed(2)} → ${yaw1.toFixed(2)}`);
    await liftAll(); await frames(3);
    check(!(await ev(`__game.ctx.input.attackHeld`)) && Math.abs(await ev(`__game.ctx.input.move.y`)) < 0.01, 'lifting the fingers releases attack and stick');
    // tap on the weapon bar
    const slot = await rect('.cz-slot[data-slot="1"]');
    await down(3, slot.x + slot.w / 2, slot.y + slot.h / 2); await sleep(60); await liftAll(); await frames(3);
    check((await ev(`__game.ctx.zombies.weapon`)) === 'epee', 'a tap on the weapon bar takes the sword', await ev(`__game.ctx.zombies.weapon`));
    check((await ev(`__irec.attack`)) === 1, 'tapping the bar is not an attack');
    await ev(`__set({ ready: 1 })`); await frames(3);
    check(await ev(`document.querySelector('.cp-attack').classList.contains('ready')`), 'button lit when ready');
  }

  if (only.includes('end')) {
    // ---- dawn → victory card → « Rejouer »
    await ev(`__set({ wave: 5, stage: 'aube', left: 0, alive: 0, defeated: 64, weapons: ['poings', 'epee', 'hache', 'arbalete'], weapon: 'hache', hint: null }); __game.ctx.economy.addCoins(52, 'zombie'); __emit('zombies:won', { defeated: 64, time: 571 }); __game.ctx.game.runTime = 571; __game.ctx.game.phase = 'won'`);
    await sleep(450);
    const b5 = await bannerUp();
    await shot(`${tag}-10-aube`);
    check(b5 === 'L’AUBE SE LÈVE !', 'banner « L’aube se lève ! »', b5);
    check(/aube se lève/.test(await ev(`document.querySelector('.cz-wave').innerText`)), 'wave plate at dawn');
    await page.waitForFunction(() => document.querySelector('.cz-end')?.classList.contains('open'), null, { timeout: 120000 });
    await sleep(700); await frames(2);
    const vt = await ev(`document.querySelector('.cz-end').textContent.replace(/\\s+/g, ' ')`);
    check(/survécu à la nuit/.test(vt) && /64/.test(vt) && /9:31/.test(vt) && /Rejouer/.test(vt) && /Retour à la Cité/.test(vt), 'victory card: line, zombies, time, buttons', vt);
    check((await ev(`document.querySelectorAll('.cz-end-w.on').length`)) === 3, 'victory card: three weapons found');
    const card = await rect('.cz-end .cp-card');
    check(onScreen(card), 'victory card fits the screen', JSON.stringify(card));
    await shot(`${tag}-11-victoire`);
    await page.click('.cz-end-retry', { timeout: 60000 }); await frames(4);
    check((await ev(`__zrec.restart`)) === 1 && (await ev(`__game.ctx.game.phase`)) === 'playing' && !(await ev(`document.querySelector('.cz-end').classList.contains('open')`)), '« Rejouer » → ctx.zombies.restart(), card closed');
    await sleep(600); await frames(3);
    const h5 = await ev(`[...document.querySelectorAll('.cz-heart')].map((h) => h.classList.contains('off') ? 0 : 1).join('')`);
    check(h5 === '11111', 'new night: hearts full again', h5);

    // ---- defeat card → « Réessayer »
    await ev(`__set({ wave: 3, stage: 'vague', hearts: 0, left: 9, defeated: 21 }); __emit('player:hurt', { hearts: 0, maxHearts: 5 }); __emit('zombies:lost', { wave: 3, defeated: 21, time: 230 }); __game.ctx.game.phase = 'lost'`);
    await page.waitForFunction(() => document.querySelector('.cz-end')?.classList.contains('open'), null, { timeout: 120000 });
    await sleep(700); await frames(2);
    const lt = await ev(`document.querySelector('.cz-end').textContent.replace(/\\s+/g, ' ')`);
    check(/zombies t’ont eu/.test(lt) && /3\/5/.test(lt) && /Réessayer/.test(lt), 'defeat card: line, wave reached, « Réessayer »', lt);
    check(onScreen(await rect('.cz-end .cp-card')), 'defeat card fits the screen');
    await shot(`${tag}-12-defaite`);
    await page.click('.cz-end-retry', { timeout: 60000 }); await frames(4);
    check((await ev(`__zrec.restart`)) === 2 && (await ev(`__game.ctx.game.phase`)) === 'playing', '« Réessayer » → a new night');

    // ---- « Retour à la Cité » reloads into the Cité
    await ev(`__set({ hearts: 0 }); __game.ctx.game.phase = 'lost'`);
    await page.waitForFunction(() => document.querySelector('.cz-end')?.classList.contains('open'), null, { timeout: 120000 });
    await sleep(500);
    await Promise.all([page.waitForNavigation({ timeout: 120000 }), page.click('.cz-end-home', { timeout: 60000 })]);
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180000 });
    check((await ev(`__game.ctx.world`)) === 'cite', '« Retour à la Cité » reloads into the Cité');
    await ev(`(() => { try { localStorage.removeItem('cite-perchee:monde'); } catch {} })()`);
  }

  if (fails.length) throw new Error(`zombies-hud: ${fails.length} check(s) failed: ${fails.join(' | ')}`);
  log('zombies-hud: all checks passed');
};
