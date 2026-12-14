// The shop UI « Chez Chouette »: purse, « Boutique » prompt, shop screen (tabs, try-on, buy, not enough coins,
// wear / take off, powers switch, Carnet), keyboard focus, closing (×, Esc, E), « Mon sac » from the pause menu, and the
// coins line of the win card. Real taps on touch devices (CDP touch events), mouse clicks on desktop.
//   node tools/shot.mjs --script tools/scenarios/shop.mjs --out shots/boutique-ui/x.png [--device mobile|portrait] [--backend webgpu]
//        [--params "tag=gl-desk&tod=1&win=1&shots=1"]
// Params: tag (file prefix), tod (time of day for the pictures), shots=0 (checks only), win=1 (also the finale + win card).
export default async ({ page, shot, ev, sleep, frames, log, context }) => {
  const q = new URL(page.url()).searchParams;
  const tag = q.get('tag') ?? 'shop';
  const tod = +(q.get('tod') ?? 0);
  const pics = q.get('shots') !== '0';
  const vp = page.viewportSize();
  const touch = vp.width < 900 || vp.height > vp.width;
  const portrait = vp.height > vp.width;
  const cdp = touch ? await context.newCDPSession(page) : null;
  let fails = 0;
  const check = (name, ok, detail = '') => { if (!ok) fails++; log(ok ? 'PASS' : 'FAIL', name, detail); };
  const snap = async (name) => { if (pics) await shot(`${tag}-${name}`); };
  const rect = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height } : null; })()`);
  /** A real tap (touch) or click (mouse) in the middle of the element. */
  const tap = async (sel) => {
    await ev(`document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: 'nearest', inline: 'nearest' })`);
    await sleep(50);
    const r = await rect(sel);
    if (!r) { log('  (missing)', sel); return false; }
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y, radiusX: 6, radiusY: 6, force: 1, id: 1 }] });
      await sleep(60);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else await page.mouse.click(r.x, r.y);
    await sleep(80);
    return true;
  };
  const card = (id) => `.cp-shop .cp-item[data-id="${id}"]`;
  const W = () => ev(`__game.wallet()`);
  const actLabel = () => ev(`document.querySelector('.cp-shop-act-label').textContent.trim()`);

  await frames(6);
  await ev(`__game.resetSave(); __game.setTimeOfDay(${tod})`);
  if (touch) { // the game learns "touch" from a finger on the canvas
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: vp.width * 0.75, y: vp.height * 0.3, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await frames(4);

  // ---- purse: hidden with no coin, slides in with the first one, ticks up
  check('purse hidden before the first coin', !(await ev(`document.querySelector('.cp-purse').classList.contains('show')`)));
  await ev(`__game.openChest('k_bienvenue')`);
  await frames(2);
  const p1 = await ev(`({ show: document.querySelector('.cp-purse').classList.contains('show'), n: +document.querySelector('.cp-purse b').textContent })`);
  check('purse shows up with the first chest', p1.show, JSON.stringify(p1));
  await frames(12);
  const p2 = +(await ev(`document.querySelector('.cp-purse b').textContent`));
  check('purse ticks up to the purse value', p2 === 10, `shown ${p2}`);
  await ev(`__game.giveCoins(65)`);
  await frames(16);

  // ---- prompt on the rug
  await ev(`__game.gotoShop()`);
  await frames(14);
  const pr = await ev(`({ show: document.querySelector('.cp-shop-prompt').classList.contains('show'), near: __game.economy.shop.near, bubble: document.querySelector('.cp-shop-bubble').classList.contains('show') })`);
  check('« Boutique » prompt up on the rug', pr.show && pr.near, JSON.stringify(pr));
  const pb = await rect('.cp-shop-prompt');
  check('prompt is a big target (≥ 56 px)', pb && pb.h >= 56, JSON.stringify(pb));
  await snap('1-prompt');

  // ---- open with a tap / click on the prompt
  await tap('.cp-shop-prompt');
  await frames(4);
  await ev(`__game.shopCam(${portrait ? "'portrait'" : "'landscape'"})`);
  const o = await ev(`({ open: __game.economy.shop.open, modal: document.querySelector('.cp-shop').classList.contains('open'), prompt: document.querySelector('.cp-shop-prompt').classList.contains('show') })`);
  check('tap on the prompt opens the shop', o.open && o.modal && !o.prompt, JSON.stringify(o));
  await frames(10);
  await snap('2-open');

  // ---- try on (tap a card) — even too expensive
  await tap(card('voile:dragon'));
  await frames(3);
  let w = await W();
  check('tap on a card tries it on (even too expensive)', w.look.voile === 'dragon' && w.voile === 'cite', JSON.stringify(w.look));
  check('action reads « Encore 25 pièces »', /Encore 25 pi/.test(await actLabel()), await actLabel());
  await sleep(400);
  await ev(`window.__ref = 0; __game.ctx.events.on('shop:refused', () => __ref++)`);
  await tap('.cp-shop-act');
  await frames(3);
  const ref = await ev(`({ n: __ref, say: document.querySelector('.cp-shop-say span').textContent })`);
  check('not enough coins: refusal + kind owl line', ref.n === 1 && /Il te manque 25 pi/.test(ref.say), JSON.stringify(ref));
  await snap('3-refused');

  // ---- buy (double-tap guard: an immediate tap after the selection does nothing)
  // select and press the action in the same instant (a double tap): nothing is bought
  await ev(`(() => { document.querySelector(${JSON.stringify(card('voile:nuage'))}).dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); document.querySelector('.cp-shop-act').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); })()`);
  w = await W();
  check('the action button is armed only after 350 ms', !w.owned.includes('voile:nuage'), JSON.stringify(w.owned));
  await sleep(420);
  await tap('.cp-shop-act');
  await snap('4a-buying');
  await frames(2);
  w = await W();
  check('buy: owned, worn, paid', w.owned.includes('voile:nuage') && w.voile === 'nuage' && w.coins === 15, JSON.stringify({ c: w.coins, v: w.voile }));
  await snap('4-bought');
  await frames(14);
  const st = await ev(`({ worn: document.querySelector(${JSON.stringify(card('voile:nuage'))}).classList.contains('worn'), label: document.querySelector('.cp-shop-act-label').textContent.trim(), wallet: document.querySelector('.cp-shop-wallet b').textContent })`);
  check('card shows « Porté ✓ », header purse rolled to 15', st.worn && /Port/.test(st.label) && st.wallet === '15', JSON.stringify(st));
  await snap('5-worn');

  // ---- take off → the starter comes back; tap the bought one again → worn in one tap
  await tap('.cp-shop-off');
  await frames(2);
  check('« Enlever » puts the Voile de la Cité back', (await W()).voile === 'cite');
  await tap(card('voile:nuage'));
  await frames(2);
  check('one tap on an owned voile wears it', (await W()).voile === 'nuage');

  // ---- tabs: sillages, pouvoirs (buy + switch), carnet
  await ev(`__game.giveCoins(200)`);
  await tap('.cp-shop-tab[data-tab="sillage"]');
  await frames(4);
  await tap(card('sillage:or'));
  await sleep(400);
  await tap('.cp-shop-act');
  await frames(6);
  check('buy a sillage', (await W()).sillage === 'or');
  await snap('6-sillages');
  await tap('.cp-shop-tab[data-tab="pouvoir"]');
  await frames(3);
  await tap(card('pouvoir:bottes'));
  await sleep(400);
  await tap('.cp-shop-act');
  await frames(3);
  w = await W();
  check('buy a power: switched on', w.powers.includes('bottes'), JSON.stringify(w.powers));
  await sleep(400);
  await tap('.cp-shop-act');
  await frames(3);
  w = await W();
  check('the power switch turns it off', !w.powers.includes('bottes') && /sactiv/.test(await actLabel()), JSON.stringify(w.powers));
  await snap('7-pouvoirs');
  await ev(`['k_taverne', 'k_pont', 'k_plongeon', 'k_ballon_sud'].forEach((id) => __game.openChest(id))`);
  await tap('.cp-shop-tab[data-tab="carnet"]');
  await frames(4);
  const cn = await ev(`({ count: document.querySelector('.cp-carnet-count').textContent, found: document.querySelectorAll('.cp-carnet-line.found').length })`);
  check('Carnet counts the chests found', cn.count === '5/18' && cn.found === 5, JSON.stringify(cn));
  await snap('8-carnet');
  // the royal chest gave the Voile Royale: it is no longer a « ??? »
  await tap('.cp-shop-tab[data-tab="voile"]');
  await frames(3);
  const roy = await ev(`({ hidden: document.querySelector(${JSON.stringify(card('voile:royale'))}).classList.contains('hidden'), name: document.querySelector(${JSON.stringify(card('voile:royale'))} + ' .cp-item-name').textContent })`);
  check('chest exclusive revealed once found', !roy.hidden && roy.name === 'Voile Royale', JSON.stringify(roy));
  await snap('9-voiles-royale');

  // ---- keyboard focus (desktop): arrows move the focus between cards
  if (!touch) {
    await page.keyboard.press('ArrowLeft');
    await frames(2);
    const f1 = await ev(`document.activeElement?.dataset?.id ?? document.activeElement?.className`);
    await page.keyboard.press('ArrowDown');
    await frames(2);
    const f2 = await ev(`document.activeElement?.dataset?.id ?? document.activeElement?.className`);
    check('arrow keys move the focus across the cards', !!f1 && !!f2 && f1 !== f2, `${f1} → ${f2}`);
    await snap('10-focus');
  }

  // ---- gamepad (a fake pad: the shop polls navigator.getGamepads while open): d-pad moves, A acts, LB/RB tabs, B closes
  if (!touch) {
    await ev(`(() => {
      const btn = () => ({ pressed: false, value: 0 });
      window.__pad = { connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn), id: 'fake', index: 0, mapping: 'standard' };
      navigator.getGamepads = () => [window.__pad];
      window.__press = (i, on) => { window.__pad.buttons[i] = { pressed: on, value: on ? 1 : 0 }; };
    })()`);
    const press = async (i) => { await ev(`__press(${i}, true)`); await frames(2); await ev(`__press(${i}, false)`); await frames(2); };
    await frames(3);
    await press(5); // RB → next tab
    const t1 = await ev(`document.querySelector('.cp-shop-tab.on').dataset.tab`);
    check('gamepad RB goes to the next tab', t1 === 'sillage', t1);
    await press(15); // d-pad right
    const g1 = await ev(`({ id: document.activeElement?.dataset?.id, ring: !!document.querySelector('.cp-shop .cp-pad-focus') })`);
    check('gamepad d-pad moves the focus (with the ring)', !!g1.id && g1.ring, JSON.stringify(g1));
    await press(4); // LB → back to voiles
    await press(1); // B closes
    check('gamepad B closes the shop', !(await W()).shop.open);
    await page.keyboard.press('KeyE');
    await frames(3);
  }

  // ---- close with × (try-on dropped)
  await tap(card('voile:dragon'));
  await frames(2);
  await tap('.cp-shop-x');
  await frames(4);
  w = await W();
  check('× closes the shop and drops the try-on', !w.shop.open && w.look.voile === w.voile, JSON.stringify({ shop: w.shop, look: w.look }));
  // ---- E opens, Esc closes (keyboard), prompt comes back
  if (!touch) {
    await page.keyboard.press('KeyE');
    await frames(3);
    check('E opens the shop on the rug', (await W()).shop.open);
    await page.keyboard.press('Escape');
    await frames(3);
    const e2 = await ev(`({ open: __game.economy.shop.open, paused: document.querySelector('.cp-pause').classList.contains('open') })`);
    check('Esc closes the shop (and does not pause)', !e2.open && !e2.paused, JSON.stringify(e2));
  }
  await frames(8);
  check('prompt back after closing', await ev(`document.querySelector('.cp-shop-prompt').classList.contains('show')`));
  await ev(`__game.shopCam()`);

  // ---- « Mon sac » from the pause menu
  await ev(`document.querySelector('.cp-pause-btn').click()`);
  await frames(3);
  const hasBag = !!(await rect('.cp-pause .cp-shop-bagbtn'));
  check('pause menu has « Mon sac »', hasBag);
  await snap('11-pause');
  await tap('.cp-pause .cp-shop-bagbtn');
  await frames(4);
  const bag = await ev(`({ bag: document.querySelector('.cp-shop').classList.contains('bag') && document.querySelector('.cp-shop').classList.contains('open'), shop: __game.economy.shop.open, visible: [...document.querySelectorAll('.cp-shop .cp-item')].filter((e) => e.offsetParent).length })`);
  check('« Mon sac » opens wear-only (no fitting room)', bag.bag && !bag.shop && bag.visible >= 2, JSON.stringify(bag));
  await tap(card('voile:royale'));
  await frames(2);
  check('wear from the bag', (await W()).voile === 'royale');
  await snap('12-bag');
  if (!touch) {
    await page.keyboard.press('Escape');
    await frames(3);
    const b2 = await ev(`({ bag: document.querySelector('.cp-shop').classList.contains('open'), paused: document.querySelector('.cp-pause').classList.contains('open') })`);
    check('Esc closes the bag, back to the pause menu', !b2.bag && b2.paused, JSON.stringify(b2));
  } else {
    await tap('.cp-shop-x');
    await frames(3);
  }
  await ev(`document.querySelector('.cp-pause .cp-btn-big').click()`);
  await frames(4);

  // ---- win card: coins and chests of the run
  if (q.get('win') === '1') {
    await ev(`__gameplay.collectAll()`);
    for (let i = 0; i < 60 && !(await ev(`document.querySelector('.cp-win').classList.contains('open')`)); i++) await frames(10);
    const wl = await ev(`document.querySelector('.cp-win-treasure')?.innerText ?? ''`);
    check('win card shows the coins and chests of the run', /Pi.ces/i.test(wl) && /Coffres/i.test(wl), JSON.stringify(wl));
    await frames(10);
    await snap('13-win');
  }

  log(fails ? `SHOP: ${fails} FAILURE(S)` : 'SHOP: all checks passed');
};
