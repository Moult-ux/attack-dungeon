// Measures frame times around game start (and after a teleport) to find shader-compile hitches.
export default async ({ page, ev, sleep, log }) => {
  await ev(`window.__ft = []; (function f(){ const t = performance.now(); requestAnimationFrame(() => { window.__ft.push(Math.round(performance.now() - t)); f(); }); })()`);
  await sleep(4000);
  log('after start', JSON.stringify(await ev(`__ft.splice(0)`)));
  await ev(`__game.teleport(8,60,16,-2.3)`);
  await sleep(4000);
  log('after teleport', JSON.stringify(await ev(`__ft.splice(0)`)));
  await ev(`__game.teleport(-8,90.1,-8,0)`);
  await sleep(4000);
  log('belfry', JSON.stringify(await ev(`__ft.splice(0)`)));
  await ev(`__game.teleport(64,52.1,-20,0)`);
  await sleep(4000);
  log('market', JSON.stringify(await ev(`__ft.splice(0)`)));
  await ev(`__gameplay.collect('c_market')`);
  await sleep(4000);
  log('collect', JSON.stringify(await ev(`__ft.splice(0)`)));
};
