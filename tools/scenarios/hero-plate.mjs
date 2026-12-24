// The « Héros » plate of the title in the three worlds: on screen, clear of « Jouer », the chips, the logo, the ribbon
// and the world plate, every card reachable by a finger, the names inside their cards; then the same with extra cards,
// to know how many heroes the plate still takes (HEROES=9 node tools/shot.mjs …, default 8).
//   node tools/shot.mjs --title --script tools/scenarios/hero-plate.mjs --out shots/<dir>/x.png [--device mobile|portrait] [--size WxH]
export default async ({ page, shot, ev, frames, log }) => {
  const fails = [], want = +(process.env.HEROES ?? 8);
  const check = (ok, what, detail = '') => { log(ok ? '  ok  ' : '  FAIL', what, ok ? '' : detail); if (!ok) fails.push(what); };
  const measure = () => ev(`(() => {
    const R = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, q = (s) => document.querySelector(s);
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const plate = R(q('.cp-heroes')), out = { plate, on: plate.x >= 0 && plate.y >= 0 && plate.x + plate.w <= innerWidth && plate.y + plate.h <= innerHeight, over: [] };
    for (const s of ['.cp-btn-play', '.cp-title .cp-controls', '.cp-logo', '.cp-ribbon', '.cp-worlds']) { const e = q(s); if (e && hit(plate, R(e))) out.over.push(s); }
    const cards = [...document.querySelectorAll('.cp-hero')]; out.n = cards.length;
    out.reach = cards.every((b) => { const r = R(b.querySelector('.cp-hero-pic')), e = document.elementFromPoint(r.x + r.w / 2, r.y + r.h / 2); return e && b.contains(e); });
    out.tap = Math.min(...cards.map((b) => R(b).w)); out.rows = new Set(cards.map((b) => Math.round(R(b).y))).size;
    const names = cards.filter((b) => getComputedStyle(b.querySelector('.cp-hero-name')).visibility !== 'hidden').map((b) => R(b.querySelector('.cp-hero-name')));
    out.names = names.every((a, i) => names.every((b, j) => i === j || !hit(a, b)));
    return out; })()`);
  for (const world of ['cite', 'zombies', 'arene']) {
    const url = new URL(page.url()); url.searchParams.set('monde', world);
    await page.goto(url.href, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180000 }); await frames(4);
    const verify = async (label) => {
      const m = await measure();
      check(m.on, `${world}, ${label}: on screen`, JSON.stringify(m.plate));
      check(!m.over.length, `${world}, ${label}: covers nothing`, m.over.join(' ') + JSON.stringify(m.plate));
      check(m.reach && m.names, `${world}, ${label}: cards reachable, names apart`, JSON.stringify(m));
      log('      ', `${m.n} cards, ${m.rows} row(s), narrowest ${m.tap.toFixed(0)} px`);
    };
    const n = await ev(`document.querySelectorAll('.cp-hero').length`);
    await verify('today'); await shot(`plate-${world}-${n}`);
    if (n < want) {
      await ev(`(() => { const all = [...document.querySelectorAll('.cp-hero')], g = all[0].parentElement; for (let i = all.length; i < ${want}; i++) { const c = all[i % all.length].cloneNode(true); c.classList.remove('on'); g.appendChild(c); } g.classList.add('cp-crowd'); })()`);
      await frames(2); await verify(`with ${want}`); await shot(`plate-${world}-${want}`);
    }
  }
  if (fails.length) throw new Error(`${fails.length} failed: ${fails.join(' | ')}`);
};
