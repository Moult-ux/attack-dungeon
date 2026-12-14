// Ordinary in-game pictures of a hero, as the player sees it (real chase camera, HUD on) plus two fixed close-ups.
//   node tools/shot.mjs --script tools/scenarios/hero.mjs --out shots/<dir>/x.png --params "hero=<key>"
//   optional params: tag=<prefix of the file names, default the hero key> · tod=0,1 (times of day, default 0)
//                    only=spawn,face,run,jump,glide,glide-side (subset)
// Saves <dir>/<tag>-spawn.png, -face, -run, -jump, -glide, -glide-side (with a "-dusk"-like suffix for other hours).
// The hero is driven through `__player.autopilot` (it writes ctx.input: the same path as a real player).
export default async ({ page, shot, ev, frames, info, log }) => {
  const q = new URL(page.url()).searchParams;
  const hero = await ev(`__game.hero()`);
  const tag = q.get('tag') ?? hero;
  const tods = (q.get('tod') ?? '0').split(',').map(Number);
  const only = q.get('only')?.split(',');
  const want = (name) => !only || only.includes(name);
  const SPAWN = `6, 60.05, 14, -2.57`;
  // Camera placed relative to the hero: `back` metres behind (negative = in front), `side` to its left, `up` above the feet.
  const camAround = (back, side, up, aim = 1.1) => ev(`(() => { const p = __game.ctx.player, s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    __game.cam(p.position.x - s * ${back} + c * ${side}, p.position.y + ${up}, p.position.z - c * ${back} - s * ${side}, p.position.x, p.position.y + ${aim}, p.position.z); })()`);
  const freeze = async (name) => { await ev(`__player.paused = true`); await frames(2); await shot(name); await ev(`__player.paused = false`); };

  for (const tod of tods) {
    const sfx = tod === 0 ? '' : `-tod${String(tod).replace('.', '')}`;
    await ev(`__game.setTimeOfDay(${tod}); __player.autopilot = null; __game.cam(); __game.teleport(${SPAWN})`);
    await frames(8);
    if (want('spawn')) await shot(`${tag}-spawn${sfx}`);
    if (want('face')) { await camAround(-3.4, 0.9, 1.5); await frames(3); await shot(`${tag}-face${sfx}`); await ev(`__game.cam()`); }

    if (want('run')) {
      await ev(`__game.teleport(${SPAWN}); __player.autopilot = (input) => { input.move.x = 0; input.move.y = 1; }`);
      await frames(16);
      await freeze(`${tag}-run${sfx}`);
    }
    if (want('jump')) {
      await ev(`__game.teleport(${SPAWN}); window.__n = 0; __player.autopilot = (input) => { input.move.x = 0; input.move.y = 1; input.jumpHeld = __n > 6; if (__n++ === 7) input.jumpPressed = true; }`);
      await frames(14);
      await freeze(`${tag}-jump${sfx}`);
    }
    if (want('glide') || want('glide-side')) {
      // High above the plaza, heading out over the clouds: hold the button → the glider opens, push forward.
      await ev(`__game.teleport(6, 84, 14, 0.57); __player.rig.snapBehind(__player.ctrl); __player.autopilot = (input) => { input.move.x = 0; input.move.y = 1; input.jumpHeld = true; }`);
      await frames(34);
      const st = await ev(`__player.state()`);
      log('glide', JSON.stringify({ gliding: st.gliding, p: st.p, amount: await ev(`+__player.hero.gliderAmount.toFixed(2)`) }));
      if (want('glide')) await freeze(`${tag}-glide${sfx}`);
      if (want('glide-side')) { await ev(`__player.paused = true`); await camAround(-4.6, 3.6, 2.6, 1.6); await frames(3); await shot(`${tag}-glide-side${sfx}`); await ev(`__game.cam(); __player.paused = false`); }
    }
    await ev(`__player.autopilot = null`);
  }
  const i = await info();
  log('hero', hero, 'backend', i.backend, 'tier', i.tier, 'dc', i.drawCalls, 'tri', i.triangles, 'breakdown', JSON.stringify(await ev(`(() => { const b = __game.breakdown(); return { hero: b.hero, glider: b.glider }; })()`)));
};
