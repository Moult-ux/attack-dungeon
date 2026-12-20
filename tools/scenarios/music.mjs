// The background music of La Cité Perchée: silent until the first gesture, then fetched once and looped, paused by
// the mute button and while the page is hidden, absent from the zombie night.
//   node tools/shot.mjs --title --script tools/scenarios/music.mjs --out shots/<dir>/x.png
export default async ({ page, ev, frames, sleep, log }) => {
  const fails = [];
  const check = (ok, what, detail = '') => { log(ok ? '  ok  ' : '  FAIL', what, detail); if (!ok) fails.push(what); };
  const ready = async () => { await page.waitForFunction(() => window.__game?.ready === true, null, { timeout: 180000 }); await frames(3); };
  // every <audio> the game makes, to look at it from outside (the module keeps its element private)
  const spy = `(() => { if (window.__audios) return; window.__audios = []; const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { if (!window.__audios.includes(this)) window.__audios.push(this); return play.call(this); }; })()`;
  const fetched = () => ev(`performance.getEntriesByType('resource').filter((e) => e.name.includes('islands-of-the-sky')).length`);
  const state = () => ev(`(() => { const a = window.__audios?.[0]; return a ? { paused: a.paused, t: +a.currentTime.toFixed(2), loop: a.loop, d: Math.round(a.duration) } : null; })()`);

  await ready(); await ev(spy);
  await sleep(1500);
  check((await fetched()) === 0, 'no music fetched before the first gesture');

  await page.mouse.click(640, 200); await sleep(3000);
  check((await fetched()) === 1, 'music fetched once after the first gesture', await fetched());
  const s1 = await state();
  check(!!s1 && !s1.paused && s1.loop, 'playing, looped', JSON.stringify(s1));
  check(!!s1 && s1.d > 170 && s1.d < 185, 'about three minutes long', s1?.d);
  await sleep(1500);
  const s2 = await state();
  check(!!s2 && s2.t > s1.t + 1, 'time advances', `${s1?.t} → ${s2?.t}`);

  await ev(`window.dispatchEvent(new CustomEvent('cite:mute', { detail: true }))`); await sleep(300);
  check((await state())?.paused === true, 'mute pauses it');
  await ev(`window.dispatchEvent(new CustomEvent('cite:mute', { detail: false }))`); await sleep(300);
  await page.mouse.click(640, 200); await sleep(500);
  check((await state())?.paused === false, 'unmute plays it again');
  await page.mouse.click(640, 200); await sleep(500);
  check((await fetched()) === 1, 'still fetched only once', await fetched());

  // ---- the zombie night has no music
  await page.goto(page.url().replace(/[?#].*$/, '') + '?monde=zombies', { waitUntil: 'load' });
  await ready(); await ev(spy);
  await page.mouse.click(640, 200); await sleep(3000);
  check((await fetched()) === 0 && (await state()) === null, 'zombie night: no music', await fetched());

  if (fails.length) throw new Error(`music: ${fails.length} check(s) failed: ${fails.join(' | ')}`);
  log('music: all checks passed');
};
