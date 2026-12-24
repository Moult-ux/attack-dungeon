// The hero picker of the UI, driven like a player would: title cards (mouse/touch click, keyboard arrows), the camera
// close-up it triggers, « Jouer » still reachable, the pause menu's « Changer de héros », the remembered choice, and
// the default hero for a new player, for a saved key that no longer exists and when localStorage is refused.
//   node tools/shot.mjs --title --script tools/scenarios/hero-picker.mjs --out shots/<dir>/x.png [--device mobile|portrait]
export default async ({ page, shot, ev, frames, sleep, log }) => {
  const fails = [];
  const check = (ok, what, detail = '') => { log(ok ? '  ok  ' : '  FAIL', what, detail); if (!ok) fails.push(what); };
  const CLICK = { timeout: 120000 };
  const ready = async () => { await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180000 }); await frames(3); };
  const tap = async (sel) => {
    // touch devices get a real tap, the others a mouse click
    if (await ev(`matchMedia('(pointer: coarse)').matches`)) await page.tap(sel, CLICK); else await page.click(sel, CLICK);
  };
  const rect = (sel) => ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const overlap = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  // ---- a new player: default hero, cards in place, « Jouer » free
  await ev(`(() => { try { localStorage.removeItem('cite-perchee:heros'); } catch {} })()`);
  await page.reload({ waitUntil: 'load' }); await ready();
  check((await ev(`__game.hero()`)) === 'fidele', 'new player: Le Fidèle is the hero', await ev(`__game.hero()`));
  check((await ev(`__game.ctx.game.phase`)) === 'title', 'title screen');
  const cards = await ev(`[...document.querySelectorAll('.cp-hero')].map((b) => b.dataset.key + (b.classList.contains('on') ? '*' : ''))`);
  check(cards.join() === 'fidele*,mage,farceur,sorciere,samourai,poupee,canonnier,aile', 'eight cards, Le Fidèle selected', cards.join());
  const imgs = await ev(`Promise.all([...document.querySelectorAll('.cp-hero img')].map((i) => i.decode().then(() => i.naturalWidth, () => 0)))`);
  check(imgs.every((w) => w > 0), 'portraits load', imgs.join());
  const play = await rect('.cp-btn-play'), picker = await rect('.cp-heroes'), chips = await rect('.cp-title .cp-controls');
  const vw = await ev('innerWidth'), vh = await ev('innerHeight');
  check(!overlap(play, picker) && !overlap(chips, picker), 'picker does not cover « Jouer » or the controls', JSON.stringify({ play, picker }));
  check(picker && picker.x >= 0 && picker.y >= 0 && picker.x + picker.w <= vw && picker.y + picker.h <= vh, 'picker fully on screen', JSON.stringify(picker));
  await shot('picker-1-title');

  // ---- choose the Mage on the title: live swap + close-up of the hero
  await tap('.cp-hero[data-key="mage"]');
  check((await ev(`__game.ctx.player.showcase`)) === true, 'using the picker asks for the close-up');
  await page.waitForFunction(() => window.__game.hero() === 'mage', null, { timeout: 120000 });
  await sleep(1600); await frames(8);
  const cam = await ev(`(() => { const c = __game.ctx.camera.position, p = __game.ctx.player.position; return +c.distanceTo(p).toFixed(2); })()`);
  check(cam < 9, 'camera came close to the hero', `${cam} m`);
  check((await ev(`document.querySelector('.cp-hero[data-key="mage"]').getAttribute('aria-checked')`)) === 'true', 'Mage card selected');
  check((await ev(`(() => { try { return localStorage.getItem('cite-perchee:heros'); } catch { return 'n/a'; } })()`)) === 'mage', 'choice saved');
  await shot('picker-2-mage');

  // ---- keyboard: focus the group, arrow back to Le Fidèle (desktop only)
  if (!(await ev(`matchMedia('(pointer: coarse)').matches`))) {
    await ev(`document.querySelector('.cp-hero.on').focus()`);
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(() => window.__game.hero() === 'fidele', null, { timeout: 120000 });
    check(true, 'arrow key on the cards swaps to Le Fidèle');
    await ev(`document.activeElement.blur()`);
  } else {
    await tap('.cp-hero[data-key="fidele"]');
    await page.waitForFunction(() => window.__game.hero() === 'fidele', null, { timeout: 120000 });
    check(true, 'tap swaps back to Le Fidèle');
  }
  await sleep(1600); await frames(8);
  await shot('picker-3-fidele');

  // ---- the close-up ends by itself
  await ev(`__game.ctx.player.showcase = false`); await sleep(2200); await frames(6);
  const far = await ev(`+__game.ctx.camera.position.distanceTo(__game.ctx.player.position).toFixed(1)`);
  check(far > 20, 'back to the title orbit', `${far} m`);

  // ---- « Jouer » still works
  await page.click('.cp-btn-play', { ...CLICK, force: true }); await frames(20);
  check((await ev(`__game.ctx.game.phase`)) === 'playing', '« Jouer » starts the game');
  check((await ev(`__game.ctx.player.showcase`)) === false, 'close-up off once playing');

  // ---- pause menu: « Changer de héros »
  await ev(`document.querySelector('.cp-pause-btn').click()`); await frames(4); await sleep(500);
  check(await ev(`document.querySelector('.cp-pause').classList.contains('open')`), 'pause menu open');
  const opts = await ev(`[...document.querySelectorAll('.cp-hero-opt')].map((b) => b.textContent.trim() + (b.classList.contains('on') ? '*' : ''))`);
  check(opts.join() === 'Le Fidèle*,Le Mage,Le Farceur,La Sorcière,Le Samouraï,La Poupée,Le Canonnier,L’Ailé', 'pause menu lists every hero', opts.join());
  await tap('.cp-hero-opt[data-key="mage"]');
  await page.waitForFunction(() => window.__game.hero() === 'mage', null, { timeout: 120000 });
  await frames(3);
  check((await ev(`document.querySelector('.cp-pause').classList.contains('open')`)), 'swap in the pause menu keeps it open');
  await shot('picker-4-pause');
  await page.click('.cp-pause .cp-btn-big', CLICK); await frames(10);
  const st = await ev(`__player.state()`);
  check(st.hero === 'mage' && st.grounded, 'resumed with the Mage', JSON.stringify(st));

  // ---- a returning player: remembered choice; a saved key that no longer exists; storage refused
  await page.reload({ waitUntil: 'load' }); await ready();
  check((await ev(`__game.hero()`)) === 'mage', 'returning player keeps the Mage');
  await ev(`localStorage.setItem('cite-perchee:heros', 'aventurier')`);
  await page.reload({ waitUntil: 'load' }); await ready();
  check((await ev(`__game.hero()`)) === 'fidele', 'saved key that no longer exists → Le Fidèle', await ev(`__game.hero()`));
  await page.addInitScript(() => {
    const deny = () => { throw new DOMException('refused', 'SecurityError'); };
    Object.defineProperty(window, 'localStorage', { get: deny, configurable: true });
  });
  await page.reload({ waitUntil: 'load' }); await ready();
  check((await ev(`__game.hero()`)) === 'fidele', 'localStorage refused → Le Fidèle, no error');
  await tap('.cp-hero[data-key="mage"]');
  await page.waitForFunction(() => window.__game.hero() === 'mage', null, { timeout: 120000 });
  check(true, 'swap still works without localStorage');

  if (fails.length) throw new Error(`hero-picker: ${fails.length} check(s) failed: ${fails.join(' | ')}`);
  log('hero-picker: all checks passed');
};
