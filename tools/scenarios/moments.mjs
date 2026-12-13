// Chase-camera "moments": teleports the hero to telling places and shoots what the PLAYER sees (real camera rig, HUD on).
//   --params "tag=x&tod=0&at=spawn,market"
const AT = {
  spawn: [8, 60, 16, -2.3],
  plaza: [-3, 60, 9, 2.6],
  belfry: [-8, 90.05, -4.5, 3.14],
  market: [58, 52, -18, 1.9],
  mill: [-55, 54, 27, -1.2],
  garden: [-22, 40, -68, -2.4],
  mage: [22, 36, 70, 0.4],
  watch: [46, 68, 39, 0.6],
  bridge: [26, 56.6, -8.4, 1.88],
  step: [-9, 57, -33, -2.6],
};
export default async ({ page, shot, ev, sleep, info, log }) => {
  const q = new URL(page.url()).searchParams;
  const tods = (q.get('tod') ?? '0').split(',').map(Number);
  const at = (q.get('at') ?? Object.keys(AT).join(',')).split(',');
  const tag = q.get('tag') ?? 'm';
  for (const t of tods) {
    await ev(`__game.setTimeOfDay(${t})`);
    for (const a of at) {
      await ev(`__game.teleport(${AT[a].join(',')})`);
      await sleep(+(q.get('settle') ?? 1500));
      await shot(`${tag}-${a}-${String(t).replace('.', '')}`);
      const i = await info();
      log(a, t, 'dc', i.drawCalls, 'tri', i.triangles, JSON.stringify(i.player));
    }
  }
};
