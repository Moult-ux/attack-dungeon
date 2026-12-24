// The world picker, driven like a player would: the « Monde » cards on the title screen (visible, unobstructed,
// current world highlighted), choosing the other world (keyboard on desktop, tap on touch devices) really reloads the
// page into it, and back; « Changer de monde » in the pause menu (asked twice); refused localStorage → the choice
// travels in the URL (?monde=…).
//   node tools/shot.mjs --title --script tools/scenarios/world-picker.mjs --out shots/interface/picker/x.png [--device mobile|portrait]
export default async ({ page, shot, ev, frames, sleep, log }) => {
  const q = new URL(page.url()).searchParams;
  const tag = q.get('tag') ?? 'monde';
  const fails = [];
  const check = (ok, what, detail = '') => { log(ok ? '  ok  ' : '  FAIL', what, detail); if (!ok) fails.push(what); };
  const CLICK = { timeout: 120000 };
  const ready = async () => { await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180000 }); await frames(3); };
  const coarse = await ev(`matchMedia('(pointer: coarse)').matches`);
  const tap = async (sel) => { if (coarse) await page.tap(sel, CLICK); else await page.click(sel, CLICK); };
  /** Tap / click at the centre of an element right away (page.click waits for stability: seconds on a software GPU). */
  const quickTap = async (sel) => {
    const r = await rect(sel);
    if (coarse) await page.touchscreen.tap(r.x + r.w / 2, r.y + r.h / 2); else await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2);
  };
  const rect = (sel) => ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const overlap = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const world = () => ev(`__game.ctx.world`);
  const stored = () => ev(`(() => { try { return localStorage.getItem('cite-perchee:monde'); } catch { return 'refused'; } })()`);
  /** Run `act` and wait for the page to reload and the game to be ready again. */
  const reloadBy = async (act) => { await Promise.all([page.waitForNavigation({ timeout: 120000 }), act()]); await ready(); };
  const cards = () => ev(`[...document.querySelectorAll('.cp-world')].map((b) => b.dataset.key + (b.classList.contains('on') ? '*' : '')).join()`);

  const layout = async (label) => {
    const vw = await ev('innerWidth'), vh = await ev('innerHeight');
    const picker = await rect('.cp-worlds'), play = await rect('.cp-btn-play'), chips = await rect('.cp-title .cp-controls');
    const heroes = await rect('.cp-heroes'), logo = await rect('.cp-logo'), ribbon = await rect('.cp-ribbon');
    check(picker && picker.x >= 0 && picker.y >= 0 && picker.x + picker.w <= vw && picker.y + picker.h <= vh, `${label}: world plate fully on screen`, JSON.stringify(picker));
    check(!overlap(picker, play) && !overlap(picker, chips) && !overlap(picker, heroes), `${label}: world plate clear of « Jouer », the chips and the hero plate`, JSON.stringify({ picker, play, chips, heroes }));
    check(!overlap(picker, logo) && !overlap(picker, ribbon), `${label}: world plate clear of the logo and the ribbon`);
    check(!overlap(heroes, chips) && !overlap(heroes, play), `${label}: hero plate still clear of the chips and « Jouer »`);
    const imgs = await ev(`Promise.all([...document.querySelectorAll('.cp-world img')].map((i) => i.decode().then(() => i.naturalWidth, () => 0)))`);
    check(imgs.length === 3 && imgs.every((w) => w > 0), `${label}: the three world pictures load`, imgs.join());
    // What a tap at the centre of each card would hit is the card itself (nothing covers it).
    const hit = await ev(`[...document.querySelectorAll('.cp-world')].every((b) => { const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return e && b.contains(e); })`);
    check(hit, `${label}: every card can be tapped`);
  };

  // ---- a new player lands in the Cité
  await ev(`(() => { try { localStorage.removeItem('cite-perchee:monde'); } catch {} })()`);
  await page.reload({ waitUntil: 'load' }); await ready();
  check((await world()) === 'cite', 'default world: the Cité');
  check((await cards()) === 'cite*,zombies,arene', 'three cards, the Cité highlighted', await cards());
  await layout('Cité');
  await sleep(900);
  await shot(`${tag}-1-cite`);

  // ---- choose « La Nuit des Zombies » (keyboard on desktop: arrows move, Enter chooses; tap on touch)
  const url0 = page.url();
  if (!coarse) {
    await ev(`document.querySelector('.cp-world.on').focus()`);
    await page.keyboard.press('ArrowDown'); await frames(2);
    check((await ev(`document.activeElement?.dataset.key`)) === 'zombies' && page.url() === url0 && (await world()) === 'cite', 'arrow key moves the focus without leaving');
    await reloadBy(() => page.keyboard.press('Enter'));
  } else {
    await reloadBy(() => tap('.cp-world[data-key="zombies"]'));
  }
  check((await world()) === 'zombies', 'choosing the zombie card reloads into the zombie world', await world());
  check((await stored()) === 'zombies' && !new URL(page.url()).searchParams.has('monde'), 'choice stored, no ?monde in the URL', `${await stored()} ${page.url()}`);
  check((await ev(`document.querySelector('.cp-logo-svg').getAttribute('aria-label')`)) === 'La Nuit des Zombies', 'title shows « La Nuit des Zombies »');
  check(/zombies/.test(await ev(`document.querySelector('.cp-ribbon').innerText`)), 'ribbon speaks of zombies, not crystals');
  check((await cards()) === 'cite,zombies*,arene', 'zombie card highlighted', await cards());
  await layout('Zombies');
  await sleep(900);
  await shot(`${tag}-2-zombies`);

  // ---- a tap on the current world does nothing
  const url1 = page.url();
  await tap('.cp-world[data-key="zombies"]'); await frames(4); await sleep(400);
  check(page.url() === url1 && (await world()) === 'zombies' && (await ev(`__game.ctx.game.phase`)) === 'title', 'choosing the current world stays');

  // ---- pause menu: « Changer de monde », asked twice
  await page.click('.cp-btn-play', { ...CLICK, force: true }); await frames(15);
  check((await ev(`__game.ctx.game.phase`)) === 'playing', '« Jouer » starts the night');
  await ev(`document.querySelector('.cp-pause-btn').click()`); await frames(4); await sleep(500);
  check(await ev(`document.querySelector('.cp-pause').classList.contains('open')`), 'pause menu open');
  const go = await ev(`document.querySelector('.cp-world-go')?.innerText.trim()`);
  check(go === 'La Cité Perchée', 'pause menu offers the other world', go);
  await quickTap('.cp-world-go'); await frames(1);
  check(/Vraiment/.test(await ev(`document.querySelector('.cp-world-go').textContent`)) && (await world()) === 'zombies', 'first press only asks « Vraiment ? »');
  await shot(`${tag}-3-pause`);
  // The question goes away by itself after 3 s (real time; a software-rendered screenshot can take that long):
  // wait for it to go, then press twice in a row.
  await page.waitForFunction(() => !/Vraiment/.test(document.querySelector('.cp-world-go').textContent), null, { timeout: 30000, polling: 100 });
  check(true, 'the question goes away by itself');
  await reloadBy(async () => { await quickTap('.cp-world-go'); await quickTap('.cp-world-go'); });
  check((await world()) === 'cite' && (await stored()) === 'cite', 'second press reloads into the Cité', `${await world()} ${await stored()}`);
  check((await ev(`__game.ctx.game.phase`)) === 'title', 'back on the title screen');

  // ---- the hero chosen in one world comes along (same save)
  check(['fidele', 'mage', 'farceur', 'sorciere', 'samourai', 'poupee', 'canonnier', 'aile'].includes(await ev(`__game.hero()`)), 'hero still there');

  // ---- localStorage refused: the choice travels in the URL
  await page.addInitScript(() => {
    const deny = () => { throw new DOMException('refused', 'SecurityError'); };
    Object.defineProperty(window, 'localStorage', { get: deny, configurable: true });
  });
  await page.reload({ waitUntil: 'load' }); await ready();
  check((await world()) === 'cite', 'storage refused: the Cité by default');
  await reloadBy(() => tap('.cp-world[data-key="zombies"]'));
  check((await world()) === 'zombies' && new URL(page.url()).searchParams.get('monde') === 'zombies', 'storage refused: ?monde=zombies in the URL', page.url());
  await reloadBy(() => tap('.cp-world[data-key="cite"]'));
  check((await world()) === 'cite' && new URL(page.url()).searchParams.get('monde') === 'cite', 'storage refused: and back with ?monde=cite', page.url());
  check(new URL(page.url()).searchParams.get('sync') === '1', 'the other URL parameters are kept');

  if (fails.length) throw new Error(`world-picker: ${fails.length} check(s) failed: ${fails.join(' | ')}`);
  log('world-picker: all checks passed');
};
