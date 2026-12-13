// Visual tour: fixed viewpoints × times of day. Usage:
//   node tools/shot.mjs --script tools/scenarios/tour.mjs --out shots/integration/x.png [--params "tod=0,0.7,1&views=wide,plaza&tag=gl"]
// (the params are read from the page URL so they can be passed through --params).
const VIEWS = {
  wide: [95, 92, 105, 0, 52, -5],
  wide2: [-90, 85, -110, 0, 55, 0],
  plaza: [9, 61.7, 17, -6, 64, -6],
  plaza2: [-14, 61.7, 10, 6, 62.5, -3],
  belfry: [-1, 93.2, -1, -9, 91.2, -9],
  belfryOut: [-26, 101, 10, -8, 92, -8],
  market: [48, 60, -4, 66, 53, -22],
  mill: [-44, 61, 16, -61, 56, 29],
  garden: [-12, 48, -56, -27, 41, -73],
  mage: [10, 44, 58, 24, 38, 75],
  watch: [38, 73, 34, 48, 69, 42],
  steps: [2, 63, -26, -16, 53, -45],
  bridge: [19, 62, -4, 50, 53, -16],
  under: [60, 30, 60, 0, 50, 0],
  updraft: [10, 64, 0, 0.6, 72, -8],
};
export default async ({ page, shot, ev, sleep, info, log }) => {
  const q = new URL(page.url()).searchParams;
  const tods = (q.get('tod') ?? '0').split(',').map(Number);
  const views = (q.get('views') ?? Object.keys(VIEWS).join(',')).split(',');
  const tag = q.get('tag') ?? 't';
  for (const t of tods) {
    await ev(`__game.setTimeOfDay(${t})`);
    for (const v of views) {
      await ev(`__game.cam(${VIEWS[v].join(',')})`);
      await sleep(+(q.get('settle') ?? 1800));
      await shot(`${tag}-${v}-${String(t).replace('.', '')}`);
      const i = await info();
      log(v, t, 'dc', i.drawCalls, 'tri', i.triangles);
    }
  }
};
