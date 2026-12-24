// Touch controls with real multi-touch (CDP Input.dispatchTouchEvent). Run with --title --device mobile|portrait:
//   node tools/shot.mjs --title --device mobile --script tools/scenarios/touch.mjs --out shots/integration/touch/x.png --params "q=low&tag=gl-mobile"
export default async ({ page, shot, ev, sleep, frames, info, log, context }) => {
  const q = new URL(page.url()).searchParams;
  const tag = q.get('tag') ?? 'touch';
  const cdp = await context.newCDPSession(page);
  const vp = page.viewportSize();
  const portrait = vp.height > vp.width;
  const pts = new Map();
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...pts.entries()].map(([id, p]) => ({ id, x: p.x, y: p.y, radiusX: 8, radiusY: 8, force: 1 })) });
  const down = async (id, x, y) => { pts.set(id, { x, y }); await send('touchStart'); };
  const move = async (id, x, y) => { pts.set(id, { x, y }); await send('touchMove'); };
  // CDP cannot lift ONE finger of several (touchEnd must carry no points and releases them all; a touchMove that omits
  // a point is ignored). So: lift everything, then put the remaining fingers back where they were (the joystick
  // re-centres under its finger, which is then pushed again to the same offset).
  const lift = async (id) => {
    const rest = [...pts.entries()].filter(([i]) => i !== id);
    pts.clear();
    await send('touchEnd');
    for (const [i, p] of rest) {
      if (i === 1 && p.push) { await down(1, p.x, p.y + p.push); for (let k = 1; k <= 4; k++) { await move(1, p.x, p.y + p.push - (k * p.push) / 4); } pts.get(1).push = p.push; }
      else await down(i, p.x, p.y);
    }
  };
  let fails = 0;
  const check = (name, ok, detail = '') => { if (!ok) fails++; log(ok ? 'PASS' : 'FAIL', name, detail); };

  await sleep(1500);
  await shot(`${tag}-0-title`);
  // ---- tap "Jouer"
  const play = await ev(`(() => { const b = [...document.querySelectorAll('button')].find((b) => /jouer/i.test(b.innerText)); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  check('title has a Jouer button', !!play, JSON.stringify(play));
  if (play) { await down(1, play.x, play.y); await sleep(80); await lift(1); }
  await frames(12);
  const i0 = await info();
  check('tap on Jouer starts the game', i0.phase === 'playing', i0.phase);
  await shot(`${tag}-1-hud`);
  const ui = await ev(`(() => { const j = document.querySelector('.cp-jump'), t = document.querySelector('.cp-touch'); const r = j.getBoundingClientRect(); return { shown: t.classList.contains('show'), jump: { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }, label: j.innerText.trim(), device: __game.ctx.input.lastDevice }; })()`);
  log('touch ui', JSON.stringify(ui));
  check('touch layer shown', ui.shown);

  // ---- joystick: push forward
  const jx = portrait ? vp.width * 0.25 : vp.width * 0.18, jy = portrait ? vp.height * 0.78 : vp.height * 0.68;
  const p0 = (await info()).player.p;
  await down(1, jx, jy);
  await sleep(100);
  for (let k = 1; k <= 6; k++) { await move(1, jx, jy - k * 12); await sleep(30); }
  pts.get(1).push = 72;
  await frames(30);
  const mv = await ev(`({ move: { ...__game.ctx.input.move }, p: __game.ctx.player.position.toArray(), yaw: __player.rig.yaw })`);
  const dist = Math.hypot(mv.p[0] - p0[0], mv.p[2] - p0[2]);
  check('joystick forward moves the hero', mv.move.y > 0.9 && dist > 2, `move=${JSON.stringify(mv.move)} travelled=${dist.toFixed(1)} m`);
  await shot(`${tag}-2-joystick`);

  // ---- second finger: look drag while the stick is held
  const lx = vp.width * 0.72, ly = vp.height * (portrait ? 0.35 : 0.4);
  const yaw0 = await ev(`__player.rig.yaw`);
  await down(2, lx, ly);
  for (let k = 1; k <= 8; k++) { await move(2, lx + k * 10, ly); await sleep(40); }
  await frames(4);
  const yaw1 = await ev(`__player.rig.yaw`);
  let dy = yaw1 - yaw0; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
  check('look drag turns the camera while the stick is held', Math.abs(dy) > 0.2, `yaw ${yaw0.toFixed(2)} → ${yaw1.toFixed(2)}`);
  const stillMoving = await ev(`__game.ctx.input.move.y`);
  check('stick still held during the look drag', stillMoving > 0.9, `move.y=${stillMoving}`);
  await lift(2);
  await sleep(200);
  await lift(1);
  await frames(4);
  const rest = await ev(`({ ...__game.ctx.input.move })`);
  check('releasing the stick stops the input', Math.abs(rest.x) + Math.abs(rest.y) < 0.01, JSON.stringify(rest));

  // ---- jump button
  await ev(`window.__tev = []; for (const e of ['player:jump', 'player:glide', 'player:land']) __game.ctx.events.on(e, (d) => __tev.push([e, d.on ?? '']))`);
  // hold the button for a full-height jump so the airborne label has time to show
  await down(3, ui.jump.x, ui.jump.y);
  let sawAir = false, label = '';
  for (let k = 0; k < 40; k++) {
    const s = await ev(`({ g: __game.ctx.player.grounded, label: document.querySelector('.cp-jump').innerText.trim() })`);
    if (!s.g) { sawAir = true; label = s.label || label; if (/planer|voler/i.test(s.label)) break; }
    else if (sawAir) break;
    await frames(1);
  }
  await lift(3);
  await frames(20);
  const tev = await ev(`__tev`);
  check('jump button makes the hero jump', tev.some((e) => e[0] === 'player:jump') && sawAir, JSON.stringify(tev));
  check('button label switches to Planer (Voler for a hero with wings) in the air', /planer|voler/i.test(label), `label in the air: "${label}"`);

  // ---- jump then press again in the air and hold: glider opens; release: closes (hold-to-glide)
  await ev(`__game.teleport(-8, 90.05, -3.4, 0); __tev.length = 0`);
  await frames(6);
  await down(1, jx, jy); for (let k = 1; k <= 6; k++) { await move(1, jx, jy - k * 12); await sleep(20); }
  pts.get(1).push = 72;
  // run off the belfry through the +Z opening
  for (let k = 0; k < 80; k++) { const s = await ev(`({ g: __game.ctx.player.grounded, y: __game.ctx.player.position.y })`); if (!s.g && s.y < 89.7) break; await frames(1); }
  await down(3, ui.jump.x, ui.jump.y); await frames(2); await lift(3);
  await frames(12);
  const gl = await ev(`({ gliding: __game.ctx.player.gliding, y: +__game.ctx.player.position.y.toFixed(1), label: document.querySelector('.cp-jump').innerText.trim(), cls: document.querySelector('.cp-jump').className })`);
  check('tap in the air opens the glider', gl.gliding, JSON.stringify(gl));
  await shot(`${tag}-3-gliding`);
  await frames(15);
  await shot(`${tag}-4-gliding`);
  await down(3, ui.jump.x, ui.jump.y); await frames(2); await lift(3);
  await frames(4);
  const gl2 = await ev(`__game.ctx.player.gliding`);
  check('second tap closes the glider', gl2 === false, String(gl2));
  await lift(1);
  log(fails ? `TOUCH: ${fails} FAILURE(S)` : 'TOUCH: all checks passed');
  log('events', JSON.stringify(await ev(`__tev`)));
};
