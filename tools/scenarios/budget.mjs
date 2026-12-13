// Budgets: draw calls / triangles (whole frame, shadow pass and post included) from heavy viewpoints, plus the
// per-module breakdown of what is in the scene graph.  --params "q=low" | "q=high"
const VIEWS = {
  wide: [95, 92, 105, 0, 52, -5],
  under: [60, 30, 60, 0, 50, 0],
  aboveCitadel: [20, 100, 30, -4, 60, -4],
  title: [70, 80, 40, -4, 74, -4],
};
export default async ({ page, ev, frames, info, log }) => {
  const worst = { drawCalls: 0, triangles: 0 };
  const note = async (name) => { const i = await info(); worst.drawCalls = Math.max(worst.drawCalls, i.drawCalls); worst.triangles = Math.max(worst.triangles, i.triangles); log(name.padEnd(14), 'dc', i.drawCalls, 'tri', i.triangles); };
  for (const tod of [0, 1]) {
    await ev(`__game.setTimeOfDay(${tod})`);
    for (const [name, v] of Object.entries(VIEWS)) { await ev(`__game.cam(${v.join(',')})`); await frames(4); await note(`${name}@${tod}`); }
    await ev(`__game.cam()`);
    for (const [name, p] of Object.entries({ spawn: [6, 60.05, 14, -2.57], plazaS: [0, 60.05, 12, 3.14], belfry: [-8, 90.05, -4.5, 3.14], market: [58, 52.05, -18, 1.9], bridge: [22, 60.05, -7, 1.88] })) {
      await ev(`__game.teleport(${p.join(',')})`); await frames(5); await note(`${name}@${tod} (chase)`);
    }
  }
  await ev(`__gameplay.collectAll()`); await frames(30); await note('finale');
  const i = await info();
  log('WORST', JSON.stringify(worst), 'tier', i.tier, 'backend', i.backend, 'pixelRatio', i.pixelRatio, 'postFX', i.postFX);
  log('breakdown', JSON.stringify(await ev(`__game.breakdown()`)));
  log('collision tris', await ev(`__player.state().collisionTris`));
};
