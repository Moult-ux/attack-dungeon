// One picture of the world loaded in the page, for the world picker — run through tools/world-cards.mjs, which passes
// the options in WORLD_CARD ({ world, out, width, height, cam: [px,py,pz,tx,ty,tz], tod }).
// The UI is hidden, the camera fixed, the time of day forced; the frame is shrunk (3× supersampled) into a palette
// PNG small enough for the title screen.
import { createRequire } from 'node:module';
import { mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const sharp = createRequire(import.meta.url)('sharp');

export default async ({ page, ev, frames, log }) => {
  const o = JSON.parse(process.env.WORLD_CARD ?? '{}');
  const world = await ev(`__game.ctx.world`);
  if (o.world && world !== o.world) throw new Error(`world '${o.world}' is not loaded (got '${world}')`);
  await ev(`document.getElementById('boot').style.display = 'none'; document.getElementById('ui').style.visibility = 'hidden'`);
  await ev(`__game.setTimeOfDay(${o.tod ?? 0}); __game.cam(${o.cam.join(',')})`);
  await frames(30); // grass, clouds, lights and the hero settle
  await ev(`__game.setTimeOfDay(${o.tod ?? 0})`);
  await frames(4);
  const png = await page.screenshot({ timeout: 180000 });
  const out = resolve(o.out);
  mkdirSync(dirname(out), { recursive: true });
  let colours = 160, bytes = Infinity;
  while (colours >= 48) {
    await sharp(png).resize(o.width, o.height, { kernel: 'lanczos3' }).modulate({ saturation: 1.06 })
      .png({ palette: true, colours, dither: 0.6, effort: 10, compressionLevel: 9 }).toFile(out);
    bytes = statSync(out).size;
    if (bytes <= 58 * 1024) break;
    colours -= 32;
  }
  log(`world card ${world}: ${o.width}x${o.height}, ${colours} colours, ${bytes} bytes`);
};
